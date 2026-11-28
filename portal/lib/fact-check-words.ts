/**
 * A fact-check verdict in plain words: one sentence that carries both what the agent found and how
 * sure it is, instead of "refuted (medium confidence)". Shared by notifications, the notification
 * line, email and push, and the fact-check panel, so all of them say the same thing.
 */
export type Verdict = 'SUPPORTED' | 'REFUTED' | 'MISLEADING' | 'UNVERIFIED';
export type Confidence = 'HIGH' | 'MEDIUM' | 'LOW';

const WORD: Record<Exclude<Verdict, 'UNVERIFIED'>, string> = { SUPPORTED: 'true', REFUTED: 'false', MISLEADING: 'misleading' };
export const UNCLEAR = 'Not enough evidence to say whether this claim is true or false';

/** "This claim is probably false". */
export function factCheckSentence(verdict: Verdict | string, confidence: Confidence): string {
  const w = WORD[verdict as keyof typeof WORD];
  if (!w) return UNCLEAR; // unverified, or any label that is not a finding
  return confidence === 'HIGH' ? `The evidence shows this claim is ${w}` : confidence === 'MEDIUM' ? `This claim is probably ${w}` : `This claim may be ${w} (weak evidence)`;
}

/** A short tag for lists: "probably false", "false", "unclear". */
export function factCheckTag(verdict: Verdict | string, confidence: Confidence): string {
  const w = WORD[verdict as keyof typeof WORD];
  if (!w) return 'unclear';
  return confidence === 'HIGH' ? w : confidence === 'MEDIUM' ? `probably ${w}` : `maybe ${w}`;
}

/** An editor's accepted verdict: decided, so no hedging. "this claim is false". */
export function decidedSentence(verdict: Verdict | string): string {
  const w = WORD[verdict as keyof typeof WORD];
  return w ? `this claim is ${w}` : 'the claim stays unverified';
}

const VERDICTS: Verdict[] = ['SUPPORTED', 'REFUTED', 'MISLEADING', 'UNVERIFIED'];
const CONFIDENCES: Confidence[] = ['HIGH', 'MEDIUM', 'LOW'];

/**
 * The verdict and confidence a notification title states, for the notification line. Reads the
 * current sentences and the older "checked a claim: refuted (medium confidence)" titles.
 */
export function readFactCheckTitle(title: string): { verdict: Verdict; confidence: Confidence } | null {
  for (const verdict of VERDICTS) {
    for (const confidence of CONFIDENCES) if (title.includes(factCheckSentence(verdict, confidence))) return { verdict, confidence };
  }
  const decided = title.match(/: this claim is (true|false|misleading)$|: the claim stays (unverified)$/);
  if (decided) return { verdict: ({ true: 'SUPPORTED', false: 'REFUTED', misleading: 'MISLEADING', unverified: 'UNVERIFIED' } as const)[(decided[1] ?? decided[2]) as 'true'], confidence: 'HIGH' };
  // Titles from before plain words. Without a confidence it was an editor's accepted verdict: decided.
  const old = title.match(/: (supported|refuted|misleading|unverified)\b(?: \((low|medium|high) confidence\))?/i);
  return old ? { verdict: old[1].toUpperCase() as Verdict, confidence: (old[2]?.toUpperCase() ?? 'HIGH') as Confidence } : null;
}
