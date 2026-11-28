/**
 * Recording briefs and articles (worker only: it writes the audio volume, the portal mounts it read-only).
 * Adapted from savel-core's synthesizeSpeechToMp3 (T1063 there): Phonon streams the speech, ffmpeg
 * encodes it as it arrives into a partial file the portal can already play, and the file is
 * renamed into place once complete. Only the current version of a document's text keeps a recording.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '@/lib/config';
import { prisma } from '@/lib/prisma';
import { createLogger } from '@/lib/logger';
import { redis } from '@/lib/queue';
import { TRANSIENT_AUDIO_MS, articleSpeech, briefSpeech, docAudioPath, draftSpeech, partialAudioPath, speaksDraft, speechHash, transientAudioPath, type SpokenDoc, type Transient } from '@/lib/speech';
import { byline } from '@/lib/articles';
import type { PublishedArticle } from '@/lib/article-publish';

const log = createLogger('speech');

/** Speech for Markdown `text` as an MP3 at `mp3Path`, playable while it is written. Returns its length in seconds. */
export async function recordMp3(text: string, mp3Path: string, voice: 'female' | 'male' = 'female'): Promise<number> {
  const res = await fetch(config.ttsUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: text, voice, response_format: 'wav', stream: true }),
    signal: AbortSignal.timeout(60 * 60_000),
  });
  if (!res.ok || !res.body) throw new Error(`text to speech failed: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);

  const partPath = partialAudioPath(mp3Path);
  await fs.mkdir(path.dirname(mp3Path), { recursive: true });
  await fs.rm(partPath, { force: true });
  // A WAV of unknown length on stdin: no stream analysis before encoding (it would hold back the
  // first seconds), and each frame flushed at once. Mono speech at 64 kb/s: about 0.5 MB a minute.
  const ffmpeg = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-analyzeduration', '0', '-probesize', '32', '-f', 'wav', '-i', 'pipe:0', '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', '64k', '-flush_packets', '1', '-f', 'mp3', partPath], { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  ffmpeg.stderr.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-2000); });
  const exited = new Promise<void>((resolve, reject) => {
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}: ${stderr.trim()}`))));
  });
  const body = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream);
  try {
    await Promise.all([pipeline(body, ffmpeg.stdin), exited]);
    const { size } = await fs.stat(partPath);
    await fs.rename(partPath, mp3Path);
    return Math.round((size * 8) / 64_000);
  } catch (e) {
    body.destroy();
    ffmpeg.kill('SIGKILL');
    await fs.rm(partPath, { force: true });
    throw e;
  }
}

/**
 * The documents kept read aloud (briefs, E185; articles, E209): where each one's text comes from,
 * and its table, which carries the same audio fields (audioStatus, audioHash, audioPath, …).
 */
type AudioTable = {
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
  updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
};
/** The recordings a document keeps: finished files by hash, and partial ones being made. */
type Keep = { done: Set<string>; partial: Set<string> };
const keepOf = (pairs: [string | null, string | null][]): Keep => {
  const k: Keep = { done: new Set(), partial: new Set() };
  for (const [hash, status] of pairs) if (hash) { k.done.add(hash); if (status === 'GENERATING') k.partial.add(hash); }
  return k;
};
const DOCS: Record<SpokenDoc, { table: () => AudioTable; speech: (id: string) => Promise<string | null>; keep: (id?: string) => Promise<Map<string, Keep>> }> = {
  briefs: {
    table: () => prisma.brief as unknown as AudioTable,
    speech: async (id) => {
      const b = await prisma.brief.findUnique({ where: { id }, select: { kind: true, date: true, markdown: true } });
      return b && briefSpeech(b.markdown, b.kind, b.date);
    },
    keep: async (id) => new Map((await prisma.brief.findMany({ where: { ...(id ? { id } : {}), audioHash: { not: null } }, select: { id: true, audioHash: true, audioStatus: true } }))
      .map((r) => [r.id, keepOf([[r.audioHash, r.audioStatus]])])),
  },
  articles: {
    table: () => prisma.article as unknown as AudioTable,
    speech: async (id) => {
      const a = await prisma.article.findUnique({ where: { id }, select: { title: true, authors: true, markdown: true } });
      return a && articleSpeech(a.title, byline(a.authors), a.markdown);
    },
    // An article also keeps the recording of its published version (E209 phase 2), which the public site plays.
    keep: async (id) => new Map((await prisma.article.findMany({ where: { ...(id ? { id } : {}), OR: [{ audioHash: { not: null } }, { publishedAudioHash: { not: null } }] }, select: { id: true, audioHash: true, audioStatus: true, publishedAudioHash: true, publishedAudioStatus: true } }))
      .map((r) => [r.id, keepOf([[r.audioHash, r.audioStatus], [r.publishedAudioHash, r.publishedAudioStatus]])])),
  },
};

/** The text a document is read from now, and the version it names. */
async function currentSpeech(doc: SpokenDoc, id: string) {
  const text = await DOCS[doc].speech(id);
  return text === null ? null : { text, hash: speechHash(text) };
}

/** Seconds of a finished recording (mono, 64 kb/s). */
const secondsOf = (bytes: number) => Math.round((bytes * 8) / 64_000);

/**
 * Record `text` at `mp3` unless that version is already recorded: a member's recording and the
 * public one share the file when the texts match. Recordings run one at a time (the speech worker's
 * concurrency is 1), so a finished file found here is complete.
 */
async function recordOnce(text: string, mp3: string): Promise<number> {
  const done = await fs.stat(mp3).catch(() => null);
  return done ? secondsOf(done.size) : recordMp3(text, mp3);
}

/** Record a document's current text (the job the Listen button queues). */
export async function recordDoc(doc: SpokenDoc, id: string): Promise<{ hash: string; seconds: number } | null> {
  const s = await currentSpeech(doc, id);
  if (!s) return null;
  const table = DOCS[doc].table();
  const mp3 = docAudioPath(doc, id, s.hash);
  try {
    // Recorded under the hash it was claimed for; an edit meanwhile is picked up by the next listener.
    await table.update({ where: { id }, data: { audioStatus: 'GENERATING', audioHash: s.hash, audioPath: mp3, audioError: null, audioAt: new Date() } });
    const seconds = await recordOnce(s.text, mp3);
    await table.updateMany({ where: { id, audioHash: s.hash }, data: { audioStatus: 'READY', audioSeconds: seconds, audioAt: new Date() } });
    // The same text as the published version: the public recording is ready too.
    if (doc === 'articles') await prisma.article.updateMany({ where: { id, publishedAudioHash: s.hash, publishedAudioStatus: { not: 'READY' } }, data: { publishedAudioStatus: 'READY', publishedAudioSeconds: seconds, publishedAudioError: null, publishedAudioAt: new Date() } });
    await pruneDocAudio(doc, id);
    log.info({ doc, id, hash: s.hash, seconds }, 'recorded');
    return { hash: s.hash, seconds };
  } catch (e) {
    await table.updateMany({ where: { id, audioHash: s.hash }, data: { audioStatus: 'FAILED', audioError: (e as Error).message.slice(0, 500) } });
    throw e;
  }
}

/** The published version of an article as it is heard, and the version it names; null when unpublished or not in English. */
export async function publishedSpeech(id: string): Promise<{ text: string; hash: string } | null> {
  const a = await prisma.article.findUnique({ where: { id }, select: { published: true, publishedAt: true } });
  const p = a?.publishedAt && a.published ? (a.published as unknown as PublishedArticle) : null;
  if (!p || !speaksDraft(p.lang)) return null;
  const text = articleSpeech(p.title, byline(p.authors), p.markdown);
  return { text, hash: speechHash(text) };
}

/** Record an article's published version for the public site (queued when it is published or updated). */
export async function recordPublished(id: string): Promise<{ hash: string; seconds: number } | null> {
  const s = await publishedSpeech(id);
  if (!s) return null;
  const mp3 = docAudioPath('articles', id, s.hash);
  try {
    await prisma.article.update({ where: { id }, data: { publishedAudioStatus: 'GENERATING', publishedAudioHash: s.hash, publishedAudioError: null, publishedAudioAt: new Date() } });
    const seconds = await recordOnce(s.text, mp3);
    await prisma.article.updateMany({ where: { id, publishedAudioHash: s.hash }, data: { publishedAudioStatus: 'READY', publishedAudioSeconds: seconds, publishedAudioAt: new Date() } });
    // The same text as the current version: members' Listen plays this file too.
    await prisma.article.updateMany({ where: { id, audioHash: s.hash, audioStatus: { not: 'READY' } }, data: { audioStatus: 'READY', audioSeconds: seconds, audioPath: mp3, audioError: null, audioAt: new Date() } });
    await pruneDocAudio('articles', id);
    log.info({ id, hash: s.hash, seconds }, 'published version recorded');
    return { hash: s.hash, seconds };
  } catch (e) {
    await prisma.article.updateMany({ where: { id, publishedAudioHash: s.hash }, data: { publishedAudioStatus: 'FAILED', publishedAudioError: (e as Error).message.slice(0, 500) } });
    throw e;
  }
}

const docDir = (doc: SpokenDoc) => path.join(config.audioDir(), doc);
const AUDIO_FILE = /^([A-Za-z0-9]+)-([0-9a-f]+)\.mp3(\.part)?$/;

/**
 * Delete a document's recordings of text it no longer has (an edit, a rebuild), and forget a
 * recording that is stale. Runs after every recording and edit, so only the current one (and, for
 * an article, its published one) takes space.
 */
export async function pruneDocAudio(doc: SpokenDoc, id: string): Promise<number> {
  const s = await currentSpeech(doc, id);
  // Kept: the recording of the current text and, for an article, the one of its published version.
  const published = doc === 'articles' ? (await prisma.article.findUnique({ where: { id }, select: { publishedAudioHash: true } }))?.publishedAudioHash : null;
  const keep = new Set([s?.hash, published].filter((h): h is string => !!h));
  const files = await fs.readdir(docDir(doc)).catch(() => [] as string[]);
  let removed = 0;
  for (const f of files) {
    const m = f.match(AUDIO_FILE);
    if (!m || m[1] !== id || keep.has(m[2])) continue;
    await fs.rm(path.join(docDir(doc), f), { force: true });
    removed++;
  }
  if (s) await DOCS[doc].table().updateMany({ where: { id, audioHash: { not: s.hash } }, data: { audioStatus: null, audioHash: null, audioPath: null, audioSeconds: null, audioError: null, audioAt: null } });
  return removed;
}

export const recordBrief = (briefId: string) => recordDoc('briefs', briefId);
export const pruneBriefAudio = (briefId: string) => pruneDocAudio('briefs', briefId);

/** Daily: recordings whose document is gone or whose text changed (a missed prune), and partial files left by a crash. */
export async function sweepAudio(): Promise<number> {
  let removed = 0;
  for (const doc of Object.keys(DOCS) as SpokenDoc[]) {
    const files = await fs.readdir(docDir(doc)).catch(() => [] as string[]);
    const keep = await DOCS[doc].keep();
    for (const f of files) {
      const m = f.match(AUDIO_FILE);
      const k = m && keep.get(m[1]);
      if (k && (m[3] ? k.partial.has(m[2]) : k.done.has(m[2]))) continue;
      await fs.rm(path.join(docDir(doc), f), { force: true });
      removed++;
    }
  }
  return removed;
}

// ------------------------------------------------------- drafts and chat answers (E186, E191)
// Heard while the text is in use, then gone: no database state, only the file and a claim in Redis
// while it is being made. Deleted after TRANSIENT_AUDIO_MS by the audio clean-up.

/** The claim on a recording while it is made, so two listeners queue one. */
export const transientClaimKey = (kind: Transient, id: string, hash: string) => `erena:speech:${kind}:${id}:${hash}`;

/** The text to read now, and its version. */
export async function transientSpeech(kind: Transient, id: string): Promise<{ text: string; hash: string; lang: string } | null> {
  const src = kind === 'drafts'
    ? await prisma.draft.findUnique({ where: { id }, select: { body: true, lang: true } }).then((d) => d && { body: d.body, lang: d.lang })
    : await prisma.chatMessage.findUnique({ where: { id }, select: { content: true } }).then((m) => m && { body: m.content, lang: 'en' });
  if (!src) return null;
  const text = draftSpeech(src.body);
  return { text, hash: speechHash(text), lang: src.lang };
}

/** Record the current text, then delete recordings of its earlier versions. */
export async function recordTransient(kind: Transient, id: string): Promise<{ hash: string; seconds: number } | null> {
  const s = await transientSpeech(kind, id);
  if (!s) return null;
  try {
    const mp3 = transientAudioPath(kind, id, s.hash);
    const seconds = await recordMp3(s.text, mp3);
    for (const f of await fs.readdir(path.dirname(mp3)).catch(() => [] as string[])) {
      if (f.startsWith(`${id}-`) && !f.startsWith(`${id}-${s.hash}.`)) await fs.rm(path.join(path.dirname(mp3), f), { force: true });
    }
    return { hash: s.hash, seconds };
  } finally {
    await redis().del(transientClaimKey(kind, id, s.hash)).catch(() => {});
  }
}

/** Draft and chat recordings older than TRANSIENT_AUDIO_MS, and partial ones left by a crash. */
export async function sweepTransientAudio(now = Date.now()): Promise<number> {
  let removed = 0;
  for (const kind of ['drafts', 'chat'] as const) {
    const dir = path.join(config.audioDir(), kind);
    for (const f of await fs.readdir(dir).catch(() => [] as string[])) {
      const st = await fs.stat(path.join(dir, f)).catch(() => null);
      if (!st || now - st.mtimeMs <= (f.endsWith('.part') ? 60 * 60_000 : TRANSIENT_AUDIO_MS)) continue;
      await fs.rm(path.join(dir, f), { force: true });
      removed++;
    }
  }
  return removed;
}
