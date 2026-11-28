import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { chunkText } = await import('@/lib/pipeline/kb');

describe('chunkText', () => {
  it('keeps page numbers for PDFs (form-feed separated)', () => {
    const chunks = chunkText(`${'Page one text. '.repeat(10)}\f${'Page two text. '.repeat(10)}`);
    expect(chunks.map((c) => c.page)).toEqual([1, 2]);
  });
  it('splits long text into bounded, overlapping passages', () => {
    const chunks = chunkText('A sentence about the boundary. '.repeat(300));
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(1400);
    expect(chunks[0].page).toBeNull();
  });
  it('drops fragments too short to be evidence', () => {
    expect(chunkText('tiny')).toEqual([]);
  });
});
