import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { isMatch, MATCH, STORY_MATCH } = await import('@/lib/pipeline/claims');

describe('claim matching', () => {
  it('matches close paraphrases', () => expect(isMatch(MATCH, false)).toBe(true));
  it('needs a shared story for weaker similarity', () => {
    expect(isMatch(STORY_MATCH + 0.05, false)).toBe(false);
    expect(isMatch(STORY_MATCH + 0.05, true)).toBe(true);
  });
  it('rejects unrelated claims even within a story', () => expect(isMatch(STORY_MATCH - 0.1, true)).toBe(false));
});
