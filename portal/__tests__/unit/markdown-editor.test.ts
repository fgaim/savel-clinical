// @vitest-environment happy-dom
/**
 * E207: briefs and drafts are stored as Markdown and edited in the rich editor. Opening one and
 * saving it without edits must keep what it says and how it is laid out, and a second save must
 * change nothing (no drift from save to save). Set ERENA_BRIEF_FIXTURES to a folder of .md
 * files (e.g. briefs exported from a database) to run the same check over real briefs.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { editorExtensions, markdownOf } from '@/components/editor/extensions';

function roundTrip(source: string, document: boolean) {
  const editor = new Editor({ extensions: editorExtensions({ document }), content: source, contentType: 'markdown' });
  const first = markdownOf(editor);
  editor.commands.setContent(first, { contentType: 'markdown' });
  const second = markdownOf(editor);
  const json = JSON.stringify(editor.getJSON());
  editor.destroy();
  return { first, second, json };
}

const BRIEF = [
  '# Daily brief · 18 November 2026',
  '',
  '*What erena.fyi saw in the last 24 hours, and what to do about it.*',
  '',
  "## Editor's brief",
  '',
  'Ethiopian officials again framed **Assab** as a goal ([Addis Standard](https://addisstandard.com/x)).',
  '',
  '## Rebut: False or misleading claims to push back',
  '',
  '1. **Assab was always Ethiopian**: the 2002 boundary decision says otherwise. [Open](https://erena.fyi/items/abc123)',
  '   - Seen in 3 sources',
  '2. *Eritrea arms rebels* (AI-checked)',
  '',
  '> Rhetoric with reach is answered as it stands.',
  '',
  '| Narrative | Posts | Change |',
  '| --- | --- | --- |',
  '| ethiopia-red-sea-access | 14 | +6 |',
  '| badme-clashes | 5 | new |',
  '',
  '- [ ] Draft the reply to the navy statement',
  '- [x] Report the incitement post',
  '',
  'Some ==highlighted== and <u>underlined</u> words.',
  '',
  '---',
  '',
  'Sources: [Shabait](https://shabait.com/), [BBC](https://www.bbc.com/).',
].join('\n');

describe('brief editor round-trip', () => {
  it('keeps headings, lists, links, quotes, tables, tasks, highlight and underline', () => {
    const { first, json } = roundTrip(BRIEF, true);
    for (const type of ['heading', 'orderedList', 'bulletList', 'blockquote', 'table', 'taskList', 'horizontalRule']) expect(json).toContain(`"type":"${type}"`);
    for (const mark of ['bold', 'italic', 'link', 'highlight', 'underline']) expect(json).toContain(`"type":"${mark}"`);
    expect(first).toContain('# Daily brief · 18 November 2026');
    expect(first).toContain('[Addis Standard](https://addisstandard.com/x)');
    expect(first).toMatch(/\| ethiopia-red-sea-access\s+\| 14\s+\| \+6\s+\|/);
    expect(first).toContain('- [x] Report the incitement post');
  });

  it('is stable: a second save without edits changes nothing', () => {
    const { first, second } = roundTrip(BRIEF, true);
    expect(second).toBe(first);
  });

  it('keeps a draft to what survives being posted as text', () => {
    const { first, second } = roundTrip('The record is clear: the **2002 decision** placed Badme in Eritrea. [EEBC](https://pca-cpa.org/en/cases/99/)', false);
    expect(first).toBe('The record is clear: the **2002 decision** placed Badme in Eritrea. [EEBC](https://pca-cpa.org/en/cases/99/)');
    expect(second).toBe(first);
  });
});

const fixtures = process.env.ERENA_BRIEF_FIXTURES;
describe.skipIf(!fixtures)('real briefs (ERENA_BRIEF_FIXTURES)', () => {
  const files = fixtures ? readdirSync(fixtures).filter((f) => f.endsWith('.md')) : [];
  it.each(files)('%s survives an unedited save', (f) => {
    const source = readFileSync(path.join(fixtures!, f), 'utf8');
    const { first, second } = roundTrip(source, true);
    expect(second).toBe(first);
    // Every link in the brief is still there.
    for (const url of source.match(/\]\((https?:\/\/[^)\s]+)\)/g) ?? []) expect(first).toContain(url);
  });
});
