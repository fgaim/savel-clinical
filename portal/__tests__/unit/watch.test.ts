import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { matchTopic } = await import('@/lib/pipeline/watch');

const topics = [
  { id: 'c', terms: ['red sea'], tag: 'CONSIDER' as const },
  { id: 'm', terms: ['Assab', 'ዓሰብ'], tag: 'MUST' as const },
];

describe('matchTopic', () => {
  it('matches terms case-insensitively, preferring MUST topics', () => {
    expect(matchTopic({ title: 'Red Sea and ASSAB', text: '' }, topics)?.id).toBe('m');
  });
  it('matches Ge’ez-script terms', () => expect(matchTopic({ title: '', text: 'ወደብ ዓሰብ' }, topics)?.id).toBe('m'));
  it('looks in claims too', () => expect(matchTopic({ title: '', text: '', claims: ['Control of the Red Sea'] }, topics)?.id).toBe('c'));
  it('returns null without a match', () => expect(matchTopic({ title: 'Asmara', text: '' }, topics)).toBeNull());
});
