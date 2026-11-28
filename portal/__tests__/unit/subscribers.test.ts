import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { parseSubscriberList } = await import('@/lib/subscribers');

describe('parseSubscriberList', () => {
  it('reads plain, angle-bracket and comma forms, lower-cases and dedupes', () => {
    const r = parseSubscriberList('Aster Tesfay <Aster@Example.org>\nsemere@example.com, Semere Haile\n\nnot an email\naster@example.org');
    expect(r.people).toEqual([{ email: 'aster@example.org', name: 'Aster Tesfay' }, { email: 'semere@example.com', name: 'Semere Haile' }]);
    expect(r.invalid).toEqual(['not an email']);
  });
  it('keeps a bare address without a name', () => {
    expect(parseSubscriberList('a@b.co').people).toEqual([{ email: 'a@b.co', name: null }]);
  });
});
