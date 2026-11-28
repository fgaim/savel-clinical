import { mkdtemp, readdir, writeFile, mkdir, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const brief = { kind: 'DAILY' as const, date: new Date('2026-11-17'), markdown: '' };
const updates: unknown[] = [];
vi.mock('@/lib/prisma', () => ({
  prisma: {
    brief: {
      findUnique: async () => brief,
      findMany: async () => [{ id: 'abcde', audioHash: current(), audioStatus: 'READY' }],
      updateMany: async (q: unknown) => { updates.push(q); return { count: 1 }; },
    },
    article: { findMany: async () => [] },
  },
}));

vi.mock('@/lib/queue', () => ({ redis: () => ({ del: async () => 1 }) }));

const dir = await mkdtemp(path.join(tmpdir(), 'erena-audio-'));
process.env.ERENA_AUDIO_DIR = dir;
const { briefSpeech, draftSpeech, speaksDraft, speechHash } = await import('@/lib/speech');
const { pruneBriefAudio, sweepAudio, sweepTransientAudio } = await import('@/lib/speech-record');
const current = () => speechHash(briefSpeech(brief.markdown, brief.kind, brief.date));

const md = `# Daily brief · 2026-11-17

This is the daily brief from erena.fyi. It covers what was said.

_Based on 100 relevant posts and 101 comments on them._

## Editor's brief

Ethiopia's army chief called Eritrea a "vector of chaos" ([Firstpost](https://a.example/1), [report](https://a.example/2)). [The G7 warned](https://a.example/3) of escalation.

## Rebut: False or misleading claims to push back

- **The Asrat Blog (@renaissancedam) on X** (misleading): Claims the coast is Ethiopian. Denies sovereignty. Post: [The coast is ours](https://x.com/a/status/1)
- **ቀይ ባሕር on YouTube**: Video on Assab. Why it matters. [Original post](https://youtube.com/watch?v=1)
- **ቀይ ባሕር**: ቀይ ባሕር የኢትዮጵያ

## Comments: Posts whose comment threads need attention

- [ቀይ ባሕር የኢትዮጵያ ! | ](https://youtube.com/watch?v=2) on YouTube drew 9 comments that need attention.

## Narratives: The stories that carried the week

| Narrative | This week | Week before | Trend over 8 weeks |
| --- | --- | --- | --- |
| Assab historical claim | 86 | 35 | rising |
`;

describe('a brief as it is heard', () => {
  const spoken = briefSpeech(md, 'DAILY', new Date('2026-11-17'));
  it('opens with a spoken title and leaves out the counts line', () => {
    expect(spoken.split('\n')[0]).toBe('# erena daily brief for Tuesday, 17 November 2026.');
    expect(spoken).not.toMatch(/Based on/);
    expect(spoken).toContain('erena dot F Y I');
  });
  it('drops the sources behind a sentence and the post links closing an entry, keeping linked words', () => {
    expect(spoken).toContain('called Eritrea a "vector of chaos". [The G7 warned](https://a.example/3) of escalation.');
    expect(spoken).toContain('Claims the coast is Ethiopian. Denies sovereignty.\n');
    expect(spoken).not.toMatch(/Post:|Original post/);
  });
  it('names what the English voice cannot read instead of reading scraps', () => {
    expect(spoken).toContain('- **An account on YouTube**: Video on Assab.');
    expect(spoken).toContain('- [A post](https://youtube.com/watch?v=2) on YouTube drew 9 comments');
    expect(spoken).not.toMatch(/[ሀ-፿]/);
    expect(spoken).not.toMatch(/^- \*\*An account\*\*:\s*$/m); // nothing left to say: dropped
  });
  it('reads a table as sentences', () => {
    expect(spoken).toContain('- Assab historical claim: this week 86, week before 35, trend over 8 weeks rising.');
    expect(spoken).not.toContain('|');
  });
  it('names each version of the text', () => {
    expect(speechHash(spoken)).toMatch(/^[0-9a-f]{16}$/);
    expect(speechHash(briefSpeech(md.replace('86', '87'), 'DAILY', new Date('2026-11-17')))).not.toBe(speechHash(spoken));
  });
});

describe('old recordings', () => {
  beforeEach(async () => {
    updates.length = 0;
    brief.markdown = md;
    await mkdir(path.join(dir, 'briefs'), { recursive: true });
    for (const f of await readdir(path.join(dir, 'briefs')).catch(() => [])) await import('node:fs/promises').then((fs) => fs.rm(path.join(dir, 'briefs', f)));
  });
  it('are deleted when the brief has new text, keeping the current one and other briefs', async () => {
    const files = [`abcde-${current()}.mp3`, 'abcde-0123456789abcdef.mp3', 'abcde-0123456789abcdef.mp3.part', 'fghij-0123456789abcdef.mp3'];
    for (const f of files) await writeFile(path.join(dir, 'briefs', f), 'x');
    expect(await pruneBriefAudio('abcde')).toBe(2);
    expect((await readdir(path.join(dir, 'briefs'))).sort()).toEqual([`abcde-${current()}.mp3`, 'fghij-0123456789abcdef.mp3']);
    expect(updates).toHaveLength(1); // a stale recording is forgotten
  });
  it('and by the daily sweep, with those of briefs that are gone', async () => {
    for (const f of [`abcde-${current()}.mp3`, 'abcde-0123456789abcdef.mp3', 'zzzzz-0123456789abcdef.mp3']) await writeFile(path.join(dir, 'briefs', f), 'x');
    expect(await sweepAudio()).toBe(2);
    expect(await readdir(path.join(dir, 'briefs'))).toEqual([`abcde-${current()}.mp3`]);
  });
});

describe('a draft response as it is heard', () => {
  it('keeps its words and linked phrases, without the sources in parentheses', () => {
    const body = 'President Isaias arrived in Moscow today ([Yemane G. Meskel](https://x.com/hawelti)). It reflects [Eritrea\'s standing](/knowledge/x) abroad.';
    expect(draftSpeech(body)).toBe('President Isaias arrived in Moscow today. It reflects [Eritrea\'s standing](/knowledge/x) abroad.');
  });
  it('is read only in English', () => {
    expect(speaksDraft('en')).toBe(true);
    expect(['ti', 'am', 'ar'].some(speaksDraft)).toBe(false);
  });
});

describe('draft recordings', () => {
  it('are deleted after 48 hours, unfinished ones after an hour', async () => {
    const d = path.join(dir, 'drafts');
    await mkdir(d, { recursive: true });
    const now = Date.now();
    const at = async (f: string, hoursAgo: number) => { await writeFile(path.join(d, f), 'x'); const t = (now - hoursAgo * 3_600_000) / 1000; await utimes(path.join(d, f), t, t); };
    await at('aaaaa-0123456789abcdef.mp3', 47);
    await at('bbbbb-0123456789abcdef.mp3', 49);
    await at('ccccc-0123456789abcdef.mp3.part', 2);
    expect(await sweepTransientAudio(now)).toBe(2);
    expect(await readdir(d)).toEqual(['aaaaa-0123456789abcdef.mp3']);
  });
});
