import { describe, expect, it } from 'vitest';
import { factCheckSentence, factCheckTag, readFactCheckTitle } from '@/lib/fact-check-words';
import { notificationLine } from '@/lib/notification-line';

describe('fact-check verdicts in plain words', () => {
  it('folds the confidence into one sentence', () => {
    expect(factCheckSentence('REFUTED', 'HIGH')).toBe('The evidence shows this claim is false');
    expect(factCheckSentence('MISLEADING', 'MEDIUM')).toBe('This claim is probably misleading');
    expect(factCheckSentence('SUPPORTED', 'LOW')).toBe('This claim may be true (weak evidence)');
    expect(factCheckSentence('UNVERIFIED', 'LOW')).toBe('Not enough evidence to say whether this claim is true or false');
    expect(factCheckTag('REFUTED', 'MEDIUM')).toBe('probably false');
  });
  it('reads new and old notification titles back', () => {
    expect(readFactCheckTitle(`Fact-check: ${factCheckSentence('REFUTED', 'MEDIUM')}`)).toEqual({ verdict: 'REFUTED', confidence: 'MEDIUM' });
    expect(readFactCheckTitle('The agent checked a claim: supported (high confidence)')).toEqual({ verdict: 'SUPPORTED', confidence: 'HIGH' });
    const line = notificationLine({ type: 'FACT_CHECK_READY', title: 'Fact-check: This claim is probably false', body: 'Assab was always Ethiopian' });
    expect(line).toEqual({ text: 'Assab was always Ethiopian', tag: 'probably false', tone: 'bad' });
  });
});
