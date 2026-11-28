import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { route } = await import('@/lib/pipeline/triage');

const base = { relevance: 7, significance: 5, target: 'OTHER', harm: 'NONE', veracity: 'NOT_A_CLAIM' } as const;

describe('route', () => {
  it('never sends a comment to Amplify, but still to Rebut and Flag (E174)', () => {
    const good = { relevance: 8, significance: 6, target: 'ERITREA_POSITIVE' as const, harm: 'NONE' as const, veracity: 'SUPPORTED' as const };
    expect(route(good)).toBe('AMPLIFY');
    expect(route(good, { comment: true })).toBe('NO_ACTION');
    expect(route({ relevance: 8, significance: 6, target: 'ERITREA_TARGETED', harm: 'NONE', veracity: 'REFUTED' }, { comment: true })).toBe('REBUT');
    expect(route({ relevance: 8, significance: 6, target: 'ERITREA_TARGETED', harm: 'INCITEMENT', veracity: 'NOT_A_CLAIM' }, { comment: true })).toBe('FLAG');
  });
  it('ignores irrelevant items', () => {
    expect(route({ ...base, relevance: 3, target: 'ERITREA_TARGETED', harm: 'INCITEMENT' })).toBe('NO_ACTION');
  });
  it('answers advocacy for sanctions or pressure on Eritrea, even without a checkable claim', () => {
    expect(route({ ...base, target: 'ERITREA_TARGETED', topics: ['sanctions-pressure'] })).toBe('REBUT');
    expect(route({ ...base, target: 'ERITREA_TARGETED', topics: ['sanctions-pressure'], significance: 4 })).toBe('NO_ACTION');
    expect(route({ ...base, target: 'OTHER', topics: ['sanctions-pressure'], significance: 8 })).toBe('NO_ACTION');
  });
  it('reports harm aimed at Eritrea', () => {
    expect(route({ ...base, target: 'ERITREA_TARGETED', harm: 'ABUSE' })).toBe('FLAG');
  });
  it('rebuts false or misleading claims targeting Eritrea', () => {
    expect(route({ ...base, target: 'ERITREA_TARGETED', veracity: 'REFUTED' })).toBe('REBUT');
    expect(route({ ...base, target: 'ERITREA_TARGETED', veracity: 'MISLEADING' })).toBe('REBUT');
  });
  it('leaves low-reach falsehoods aimed at Eritrea (trolling) alone, but still reports abuse (E203)', () => {
    expect(route({ ...base, target: 'ERITREA_TARGETED', veracity: 'REFUTED', significance: 3 })).toBe('NO_ACTION');
    expect(route({ ...base, target: 'ERITREA_TARGETED', veracity: 'MISLEADING', significance: 4 })).toBe('REBUT');
    expect(route({ ...base, target: 'ERITREA_TARGETED', harm: 'ABUSE', veracity: 'REFUTED', significance: 2 })).toBe('FLAG');
  });
  it('answers an accurately stated threat to Eritrea with reach as a statement on record (E203)', () => {
    expect(route({ ...base, target: 'ERITREA_TARGETED', veracity: 'SUPPORTED', significance: 7 })).toBe('REBUT');
    expect(route({ ...base, target: 'ERITREA_TARGETED', veracity: 'SUPPORTED', significance: 5 })).toBe('NO_ACTION');
  });
  it('never answers a supportive author, even when labelled as targeting Eritrea (E203)', () => {
    const exposé = { ...base, target: 'ERITREA_TARGETED' as const, veracity: 'NOT_A_CLAIM' as const, significance: 9, stance: 'SUPPORTIVE' as const };
    expect(route(exposé)).toBe('NO_ACTION');
    expect(route({ ...exposé, veracity: 'SUPPORTED' })).toBe('AMPLIFY');
    expect(route({ ...exposé, stance: 'HOSTILE' })).toBe('REBUT');
  });
  it('pushes only supported content', () => {
    expect(route({ ...base, target: 'ERITREA_POSITIVE', veracity: 'SUPPORTED' })).toBe('AMPLIFY');
    expect(route({ ...base, target: 'ERITREA_POSITIVE', veracity: 'REFUTED' })).toBe('NO_ACTION');
    expect(route({ ...base, target: 'ERITREA_POSITIVE', veracity: 'UNVERIFIED' })).toBe('NO_ACTION');
  });
  it('leaves legitimate criticism alone', () => {
    expect(route({ ...base, target: 'OTHER', veracity: 'SUPPORTED', significance: 7 })).toBe('NO_ACTION');
    expect(route({ ...base, target: 'OTHER', veracity: 'NOT_A_CLAIM', significance: 7 })).toBe('NO_ACTION');
  });
  it('leaves neutral news of a development, confirmed or not, out of Rebut (E205)', () => {
    expect(route({ ...base, veracity: 'UNVERIFIED', significance: 9, topics: ['war-threats'] })).toBe('NO_ACTION');
    expect(route({ ...base, veracity: 'UNVERIFIED', significance: 6, topics: ['war-threats'] })).toBe('NO_ACTION');
  });
  it('sends unverified claims aimed at Eritrea with reach to Rebut, to be checked', () => {
    expect(route({ ...base, target: 'ERITREA_TARGETED', veracity: 'UNVERIFIED', significance: 6 })).toBe('REBUT');
    expect(route({ ...base, target: 'ERITREA_TARGETED', veracity: 'UNVERIFIED', significance: 5 })).toBe('NO_ACTION');
  });
});
