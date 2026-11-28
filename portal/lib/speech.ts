/**
 * Briefs read aloud (E185). One recording per version of a brief's text: the hash of the spoken
 * text names it, so an edit or a rebuild makes the old recording stale, and the worker deletes it
 * (lib/speech-record.ts). The text is Markdown for Phonon, which turns headings, paragraphs and
 * list items into pauses and reads links as their labels.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { config } from '@/lib/config';
import { BASIS_LINE } from '@/lib/report';

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const LINK = String.raw`\[[^\]]*\]\([^)\s]*\)`;
/** "([Firstpost](…))", "([ENA](…), [report](…))": the sources behind a sentence, which a listener cannot follow. */
const CITATION = new RegExp(String.raw`\s*\(\s*${LINK}(?:\s*[,;]\s*${LINK})*\s*\)`, 'g');
/** "Post: [title](…)" or "[Original post](…)" closing a list entry: the link itself, already summarised. */
const ENTRY_LINK = new RegExp(String.raw`\s*(?:(?:Post|Article|Comment):\s*${LINK}|\[Original (?:post|article|comment)\]\([^)\s]*\))\s*$`);
/** Scripts the English voice cannot read (Ge'ez, Arabic): left out rather than mangled. */
const UNREADABLE = /[ሀ-᎟ⶀ-⷟꬀-꬯؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]+(?:[\s\p{P}]+[ሀ-᎟ⶀ-⷟꬀-꬯؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]+)*/gu;

/** What the recording opens with, in place of the "# Daily brief · 2026-11-17" heading. */
export function spokenTitle(kind: 'DAILY' | 'WEEKLY', date: Date): string {
  return kind === 'DAILY' ? `erena daily brief for ${DAY.format(date)}.` : `erena weekly digest for the week ending ${SHORT.format(date)}.`;
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/** A table as sentences: "Assab historical claim: this week 86, week before 35, trend over 8 weeks rising." */
function tableSpeech(rows: string[]): string[] {
  const [head, , ...body] = rows;
  const names = cells(head).map((h) => h.toLowerCase());
  return body.map((r) => {
    const [first, ...rest] = cells(r);
    return `- ${first}: ${rest.map((v, i) => `${names[i + 1] ?? ''} ${v}`.trim()).join(', ')}.`;
  });
}

/**
 * Drop text the voice cannot read, and the punctuation it leaves dangling. A link or a name that was
 * mostly in another script is named generically ("A post", "An account") rather than read as scraps.
 */
function readable(line: string): string {
  const mostlyOther = (s: string) => { const rest = s.replace(UNREADABLE, ''); return rest !== s && (rest.match(/[A-Za-z]{2,}/g) ?? []).length < 3; };
  return line
    .replace(/\[([^\]]*)\]\(([^)\s]*)\)/g, (m, label: string, url: string) => (mostlyOther(label) ? `[A post](${url})` : m))
    .replace(/\*\*([^*]*?)( on [A-Z][\w ]*)?\*\*/g, (m, who: string, where = '') => (mostlyOther(who) || !who.trim() ? `**An account${where}**` : m))
    .replace(UNREADABLE, '')
    .replace(/\berena\.fyi\b/gi, 'erena dot F Y I')
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trimEnd();
}

/** The brief as it should be heard: its words, without links, sources, counts or tables to look at. */
export function briefSpeech(markdown: string, kind: 'DAILY' | 'WEEKLY', date: Date): string {
  const out: string[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (/^#\s/.test(raw)) { out.push(`# ${spokenTitle(kind, date)}`); continue; }
    if (BASIS_LINE.test(raw.trim()) || /^Theme:\s/.test(raw)) continue;
    if (/^\s*\|/.test(raw)) {
      const table: string[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) table.push(lines[i++]);
      i--;
      if (table.length > 2) out.push(...tableSpeech(table).map(readable));
      continue;
    }
    let line = raw.replace(CITATION, '');
    if (/^\s*- /.test(line)) line = line.replace(ENTRY_LINK, '');
    line = readable(line);
    // A list entry with only its byline left (its words were all in another script) is dropped whole.
    if (/^\s*-\s*(?:\*\*[^*]*\*\*)?\s*(?:\([^)]*\))?\s*[:.]?\s*$/.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * A draft response or a Warsay answer as it should be heard (E186): its words, without the
 * sources in parentheses. Only English is read: Phonon speaks English (a Tigrinya translation is not).
 */
export function draftSpeech(body: string): string {
  return body.replace(/\r\n/g, '\n').split('\n').map((l) => readable(l.replace(CITATION, ''))).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const speaksDraft = (lang: string) => /^en\b/i.test(lang);

/** Draft and chat recordings are kept this long, then deleted: they are heard while the text is in use. */
export const TRANSIENT_AUDIO_MS = 48 * 60 * 60_000;

/** What is read aloud for a while and then forgotten (E186): draft responses and Warsay's answers. */
export type Transient = 'drafts' | 'chat';

/** Where such a recording lives while it is kept: one file per text and version of it. */
export function transientAudioPath(kind: Transient, id: string, hash: string): string {
  return path.join(config.audioDir(), kind, `${id}-${hash}.mp3`);
}

/** Names one version of the spoken text. */
export function speechHash(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/** Documents kept read aloud, each in its own folder of the audio volume: briefs and articles (E209). */
export type SpokenDoc = 'briefs' | 'articles';

/** Where a document's recording lives: one file per document and version of its text. */
export function docAudioPath(doc: SpokenDoc, id: string, hash: string): string {
  return path.join(config.audioDir(), doc, `${id}-${hash}.mp3`);
}

export const briefAudioPath = (briefId: string, hash: string) => docAudioPath('briefs', briefId, hash);

/**
 * An article as it should be heard (E209): its title and byline, then its words, without the
 * sources in parentheses or the closing list of sources, which a listener cannot follow.
 */
export function articleSpeech(title: string, byline: string, markdown: string): string {
  const body = markdown.replace(/\r\n/g, '\n').split(/^##\s+(?:Sources|References|Notes and sources)\s*$/im)[0];
  // Figures are seen, not heard: an image line is left out.
  const lines = body.split('\n').map((l) => readable(l.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(CITATION, '')));
  return [`# ${readable(title)}.`, readable(`By ${byline}.`), '', ...lines].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The file a recording is written to while it is being made; renamed into place once complete. */
export const partialAudioPath = (mp3Path: string) => `${mp3Path}.part`;

/** A recording claimed this long ago whose worker never finished it is treated as abandoned. */
export const AUDIO_CLAIM_STALE_MS = 30 * 60_000;
