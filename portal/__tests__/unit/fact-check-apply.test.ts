import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { appliesOnItsOwn, appliedVeracity } = await import('@/lib/pipeline/fact-check');
const { route } = await import('@/lib/pipeline/triage');

const kb = { kind: 'kb' as const, url: '/knowledge/eebc-2002' };
const web = (host: string) => ({ kind: 'web' as const, url: `https://www.${host}/story` });

describe('a fact-check takes effect on its own', () => {
  it('when it shows a claim false or misleading, with the record or two independent sites behind it', () => {
    expect(appliesOnItsOwn('REFUTED', 'HIGH', [kb])).toBe(true);
    expect(appliesOnItsOwn('MISLEADING', 'MEDIUM', [web('bbc.com'), web('reuters.com')])).toBe(true);
  });
  it('not on one site, the same site twice, or low confidence', () => {
    expect(appliesOnItsOwn('REFUTED', 'HIGH', [web('bbc.com')])).toBe(false);
    expect(appliesOnItsOwn('REFUTED', 'HIGH', [web('bbc.com'), { kind: 'web', url: 'https://bbc.com/other' }])).toBe(false);
    expect(appliesOnItsOwn('REFUTED', 'LOW', [kb, web('bbc.com'), web('reuters.com')])).toBe(false);
  });
  it('takes a post off the queue as true with two independent sites, not on low confidence or the record alone', () => {
    expect(appliesOnItsOwn('SUPPORTED', 'HIGH', [web('bbc.com'), web('reuters.com')])).toBe(true);
    expect(appliesOnItsOwn('SUPPORTED', 'MEDIUM', [web('bbc.com'), web('reuters.com')])).toBe(true);
    expect(appliesOnItsOwn('SUPPORTED', 'LOW', [web('bbc.com'), web('reuters.com')])).toBe(false);
    expect(appliesOnItsOwn('SUPPORTED', 'HIGH', [kb])).toBe(false);
  });
  it('never when the evidence does not settle it: the claim stays in Check', () => {
    expect(appliesOnItsOwn('UNVERIFIED', 'HIGH', [kb, web('bbc.com'), web('reuters.com')])).toBe(false);
  });
});

describe('"true" on a post that targets Eritrea', () => {
  it('is a statement on record, answered as rhetoric, never the claim being true', () => {
    expect(appliedVeracity('SUPPORTED', 'ERITREA_TARGETED')).toBe('NOT_A_CLAIM');
    expect(appliedVeracity('SUPPORTED', 'OTHER')).toBe('SUPPORTED');
    expect(appliedVeracity('REFUTED', 'ERITREA_TARGETED')).toBe('REFUTED');
    const navyChief = { relevance: 8, significance: 7, target: 'ERITREA_TARGETED' as const, harm: 'NONE' as const, veracity: appliedVeracity('SUPPORTED', 'ERITREA_TARGETED') };
    expect(route(navyChief)).toBe('REBUT');
  });
});
