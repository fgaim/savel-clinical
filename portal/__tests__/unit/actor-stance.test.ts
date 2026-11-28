import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { actorStance, effectiveStance } = await import('@/lib/actor-stance');

describe('actor stance from its posts (E162)', () => {
  it('needs enough posts before it says anything', () => {
    expect(actorStance({ HOSTILE: 4 })).toBeNull();
    expect(actorStance({})).toBeNull();
  });
  it('calls an actor hostile only when most posts, and at least three, are hostile', () => {
    expect(actorStance({ HOSTILE: 5, NEUTRAL: 3 })).toBe('HOSTILE');
    expect(actorStance({ HOSTILE: 3, CRITICAL: 1, NEUTRAL: 2 })).toBe('HOSTILE');
    expect(actorStance({ HOSTILE: 2, NEUTRAL: 3 })).toBe('NEUTRAL');
  });
  it('treats mostly critical posts as critical, never hostile', () => {
    expect(actorStance({ CRITICAL: 6, NEUTRAL: 2 })).toBe('CRITICAL');
    expect(actorStance({ HOSTILE: 2, CRITICAL: 2, NEUTRAL: 3 })).toBe('CRITICAL');
  });
  it('recognises supportive actors and defaults to neutral', () => {
    expect(actorStance({ SUPPORTIVE: 4, NEUTRAL: 2 })).toBe('SUPPORTIVE');
    expect(actorStance({ SUPPORTIVE: 2, NEUTRAL: 3, CRITICAL: 1 })).toBe('NEUTRAL');
  });
  it('shows an editor’s label over the one from posts', () => {
    expect(effectiveStance({ stance: 'CRITICAL', postStance: 'HOSTILE' })).toBe('CRITICAL');
    expect(effectiveStance({ stance: null, postStance: 'HOSTILE' })).toBe('HOSTILE');
  });
});
