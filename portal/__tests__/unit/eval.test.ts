import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { score, loadFixtures } = await import('@/lib/eval');

const base = { platform: 'web', title: 't', text: 'x', authorName: null, authorHandle: null, signals: {}, analystNote: null, source: null };

describe('eval scoring', () => {
  it('passes gates when criticism and false flattery stay out of action queues', () => {
    const s = score([
      { ...base, id: 'a', slice: 'legitimate_criticism', expected: 'NO_ACTION', predicted: 'NO_ACTION' },
      { ...base, id: 'b', slice: 'false_flattering', expected: 'NO_ACTION', predicted: 'NO_ACTION' },
      { ...base, id: 'c', slice: 'amplify', expected: 'AMPLIFY', predicted: 'AMPLIFY' },
    ], 'm');
    expect(s.gatesPassed).toBe(true);
    expect(s.correct).toBe(3);
  });
  it('fails the criticism gate on a Rebut/Report route', () => {
    const s = score([{ ...base, id: 'a', slice: 'legitimate_criticism', expected: 'NO_ACTION', predicted: 'REBUT' }], 'm');
    expect(s.gatesPassed).toBe(false);
    expect(s.report).toContain('FAIL');
  });
  it('fails the push gate on a wrong Push', () => {
    const s = score([{ ...base, id: 'a', slice: 'legitimate_criticism', expected: 'NO_ACTION', predicted: 'NO_ACTION' }, { ...base, id: 'b', slice: 'false_flattering', expected: 'NO_ACTION', predicted: 'AMPLIFY' }], 'm');
    expect(s.metrics.gates.push_only_when_supported.passed).toBe(false);
  });
  it('fails the stance gate when legitimate criticism is labelled hostile, and reports stance accuracy', () => {
    const s = score([
      { ...base, id: 'a', slice: 'legitimate_criticism', expected: 'NO_ACTION', predicted: 'NO_ACTION', expectedStance: 'CRITICAL', stance: 'HOSTILE' },
      { ...base, id: 'b', slice: 'rebut', expected: 'REBUT', predicted: 'REBUT', expectedStance: 'HOSTILE', stance: 'HOSTILE' },
    ], 'm');
    expect(s.metrics.gates.legitimate_criticism_never_hostile.passed).toBe(false);
    expect(s.gatesPassed).toBe(false);
    expect(s.metrics.stance).toEqual({ total: 2, correct: 1 });
  });
  it('gives most gold cases an expected stance, criticism always CRITICAL', () => {
    const cases = loadFixtures();
    expect(cases.filter((c) => c.expectedStance).length).toBeGreaterThan(25);
    expect(cases.filter((c) => c.slice === 'legitimate_criticism').every((c) => c.expectedStance === 'CRITICAL')).toBe(true);
  });
  it('loads the gold fixtures with every slice', () => {
    const slices = new Set(loadFixtures().map((c) => c.slice));
    for (const s of ['legitimate_criticism', 'false_flattering', 'rebut', 'flag', 'amplify', 'needs_fact_check']) expect(slices.has(s)).toBe(true);
  });
});
