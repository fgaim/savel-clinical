import { mkdtemp, readdir, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// One article: its current text, and the hash of its published version's recording.
const article = { id: 'art01', title: 'T', authors: [] as string[], markdown: 'Current text of the article.', publishedAudioHash: 'aaaaaaaaaaaaaaaa' as string | null, publishedAudioStatus: 'READY', audioHash: null as string | null, audioStatus: null as string | null };
vi.mock('@/lib/prisma', () => ({
  prisma: {
    brief: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
    article: {
      findUnique: async () => article,
      findMany: async () => [article],
      updateMany: async () => ({ count: 0 }),
    },
  },
}));
vi.mock('@/lib/queue', () => ({ redis: () => ({ del: async () => 1 }) }));

const dir = await mkdtemp(path.join(tmpdir(), 'erena-article-audio-'));
process.env.ERENA_AUDIO_DIR = dir;
const { articleSpeech, speechHash } = await import('@/lib/speech');
const { byline } = await import('@/lib/articles');
const { pruneDocAudio, sweepAudio } = await import('@/lib/speech-record');
const current = () => speechHash(articleSpeech(article.title, byline(article.authors), article.markdown));
const files = () => readdir(path.join(dir, 'articles')).then((f) => f.sort());

describe('an article’s recordings', () => {
  beforeEach(async () => {
    await rm(path.join(dir, 'articles'), { recursive: true, force: true });
    await mkdir(path.join(dir, 'articles'), { recursive: true });
    article.publishedAudioHash = 'aaaaaaaaaaaaaaaa';
    article.audioHash = current();
    article.audioStatus = 'READY';
  });

  it('keep the published version’s recording when the text is edited', async () => {
    for (const f of [`art01-${current()}.mp3`, 'art01-aaaaaaaaaaaaaaaa.mp3', 'art01-bbbbbbbbbbbbbbbb.mp3']) await writeFile(path.join(dir, 'articles', f), 'x');
    expect(await pruneDocAudio('articles', 'art01')).toBe(1);
    expect(await files()).toEqual([`art01-${current()}.mp3`, 'art01-aaaaaaaaaaaaaaaa.mp3'].sort());
  });

  it('and through the periodic sweep, which removes those of articles that are gone', async () => {
    for (const f of [`art01-${current()}.mp3`, 'art01-aaaaaaaaaaaaaaaa.mp3', 'art01-cccccccccccccccc.mp3', 'gone1-aaaaaaaaaaaaaaaa.mp3']) await writeFile(path.join(dir, 'articles', f), 'x');
    expect(await sweepAudio()).toBe(2);
    expect(await files()).toEqual([`art01-${current()}.mp3`, 'art01-aaaaaaaaaaaaaaaa.mp3'].sort());
  });

  it('drop the old published recording once an update replaces it', async () => {
    for (const f of [`art01-${current()}.mp3`, 'art01-aaaaaaaaaaaaaaaa.mp3']) await writeFile(path.join(dir, 'articles', f), 'x');
    article.publishedAudioHash = current();
    expect(await pruneDocAudio('articles', 'art01')).toBe(1);
    expect(await files()).toEqual([`art01-${current()}.mp3`]);
  });
});
