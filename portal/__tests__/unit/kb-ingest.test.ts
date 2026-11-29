import { describe, expect, it } from 'vitest';
import { chunkText, headingOf } from '@/lib/kb-ingest';

describe('knowledge-base sections', () => {
  it('recognises EMA product-information headings, and nothing that merely starts with a number', () => {
    expect(headingOf('4.2 Posology and method of administration ')).toBe('4.2 Posology and method of administration');
    expect(headingOf('5. PHARMACOLOGICAL PROPERTIES')).toBe('5. Pharmacological properties');
    expect(headingOf('ANNEX II ')).toBe('Annex II');
    expect(headingOf('## Treat to target')).toBe('Treat to target');
    expect(headingOf('4 years of age who have had an inadequate response')).toBeNull();
    expect(headingOf('40 mg every other week')).toBeNull();
  });

  it('labels each passage with its section without changing the passages', () => {
    const body = (w: string) => `${w} `.repeat(400);
    const text = `ANNEX I\n4.1 Therapeutic indications\n${body('indicated')}\n4.2 Posology and method of administration\n${body('dose')}`;
    const c = chunkText(text);
    expect(c[0]!.section).toBe('4.1 Therapeutic indications');
    expect(c.at(-1)!.section).toBe('4.2 Posology and method of administration');
    expect(c.every((x) => !x.text.includes('#'))).toBe(true);
  });
});
