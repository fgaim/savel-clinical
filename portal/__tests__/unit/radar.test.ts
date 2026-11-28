import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { trendOf } = await import('@/lib/pipeline/radar');

describe('trendOf', () => {
  it('flags narratives that appear only this week as new', () => expect(trendOf([0, 0, 0, 3])).toBe('new'));
  it('flags sharp growth as rising', () => expect(trendOf([1, 2, 2, 5])).toBe('rising'));
  it('flags collapse as fading', () => expect(trendOf([3, 4, 6, 1])).toBe('fading'));
  it('treats small changes as steady', () => expect(trendOf([2, 3, 3, 3])).toBe('steady'));
});
