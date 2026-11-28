import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { keySimilarity, titleOf } = await import('@/lib/narratives');

describe('narratives', () => {
  it('finds keys that name the same thing', () => {
    expect(keySimilarity('haddas-ertra-daily-edition', 'haddas-ertra-newspaper-issue')).toBeGreaterThanOrEqual(0.33);
    expect(keySimilarity('ethiopia-red-sea-access-rhetoric', 'ethiopia-sea-access-rhetoric')).toBeGreaterThan(0.6);
  });
  it('does not pair keys that only share the country names', () => {
    expect(keySimilarity('ethiopia-eritrea-war-claim', 'ethiopia-eritrea-tensions')).toBeLessThan(0.33);
  });
  it('prefers the editor title', () => {
    expect(titleOf('eebc-badme-ruling')).toBe('EEBC Badme ruling');
    expect(titleOf('eebc-badme-ruling', { titles: new Map([['eebc-badme-ruling', 'The 2002 Badme ruling']]) })).toBe('The 2002 Badme ruling');
  });
});
