import { describe, expect, it } from 'vitest';
import { carryOver, chunkText, headingOf } from '@/lib/kb-ingest';

describe('knowledge-base sections', () => {
  it('recognises EMA product-information headings, and nothing that merely starts with a number', () => {
    expect(headingOf('4.2 Posology and method of administration ')).toBe('4.2 Posology and method of administration');
    expect(headingOf('5. PHARMACOLOGICAL PROPERTIES')).toBe('5. Pharmacological properties');
    expect(headingOf('4.1 Therapeutic indication ')).toBe('4.1 Therapeutic indications'); // singular in some product information
    expect(headingOf('ANNEX II ')).toBe('Annex II');
    expect(headingOf('## Treat to target')).toBe('Treat to target');
    expect(headingOf('4 years of age who have had an inadequate response')).toBeNull();
    expect(headingOf('40 mg every other week')).toBeNull();
  });

  it('starts a passage at each section, so a short section keeps a passage of its own', () => {
    const body = (w: string) => `${w} `.repeat(400);
    const text = `ANNEX I\n4. CLINICAL PARTICULARS\n4.1 Therapeutic indications\n${body('indicated')}\n4.2 Posology and method of administration\n${body('dose')}\n4.3 Contraindications\nActive tuberculosis.\n4.4 Special warnings and precautions for use\n${body('caution')}\f12\n${body('more')}`;
    const c = chunkText(text);
    expect(c[0]!.section).toBe('4.1 Therapeutic indications');
    expect(c[0]!.text.startsWith('ANNEX I 4. CLINICAL PARTICULARS 4.1')).toBe(true); // headings with nothing under them join the next passage
    expect(c.find((x) => x.section === '4.3 Contraindications')?.text).toBe('4.3 Contraindications Active tuberculosis.');
    expect(c.filter((x) => x.text.includes('Contraindications'))).toHaveLength(1); // no passage spans a heading
    expect(c.at(-1)!).toMatchObject({ page: 2, section: '4.4 Special warnings and precautions for use' }); // continues on the next page; the stray page number is dropped
    expect(c.every((x) => !x.text.includes('#'))).toBe(true);
  });

  it('carries earlier passage IDs over to the passages now holding their text', () => {
    const before = [
      { id: 'old1', text: '4.2 Posology Start with 40 mg every other week, given subcutaneously. 4.3 Contraindications Active tuberculosis or other severe infections.' },
      { id: 'old2', text: 'Something that is no longer in the document at all, anywhere.', aliases: ['older'] },
    ];
    const after = [
      { id: 'new1', text: '4.2 Posology Start with 40 mg every other week, given subcutaneously.' },
      { id: 'new2', text: '4.3 Contraindications Active tuberculosis or other severe infections.' },
    ];
    const moved = carryOver(before, after);
    expect([...moved.values()].flat()).toEqual(['old1']);
    expect(moved.has('new1') || moved.has('new2')).toBe(true);
  });
});
