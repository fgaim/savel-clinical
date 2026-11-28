import type { Item, Source } from '@/generated/prisma/client';
import type { HitlSignals } from '@/lib/pipeline/watch';

const TIER_BONUS: Record<number, number> = { 1: 2, 2: 1, 3: 0 };
const HARM_BONUS = { NONE: 0, ABUSE: 1.5, DEHUMANIZATION: 2.5, INCITEMENT: 3.5 } as const;

/**
 * Blend LLM judgement with hard signals: source tier, engagement, cross-source coverage,
 * harm severity and analyst capture. Deterministic, so ranking changes are explainable.
 */
export function score(it: Pick<Item, 'relevance' | 'significance' | 'harm' | 'alsoSeenIn' | 'signals' | 'capturedById'> & { parentUrl?: string | null }, source?: Pick<Source, 'tier'> | null, hitl: HitlSignals = {}): number {
  let s = TIER_BONUS[source?.tier ?? 2] ?? 0;
  s += (it.significance ?? 0) + (it.relevance ?? 0) * 0.5;
  if ((it.relevance ?? 0) < 4) s -= 4;
  s += HARM_BONUS[it.harm ?? 'NONE'];
  const sig = (it.signals ?? {}) as Record<string, number>;
  s += 0.5 * Math.log2(1 + (sig.views ?? 0) / 1000);
  s += 0.6 * Math.log2(1 + (sig.likes ?? 0) / 50);
  s += 0.6 * Math.log2(1 + (sig.score ?? 0) / 25);
  s += 0.5 * Math.log2(1 + (sig.comments ?? 0) / 10);
  s += 1.5 * new Set(it.alsoSeenIn).size;
  // A comment under someone else's post ranks below posts with reach of their own: articles,
  // broadcasts, official statements (E174). Its likes are already in the signals above.
  if (it.parentUrl) s -= 3;
  if (it.capturedById) s += 2; // an analyst thought it worth capturing
  // Team input (human in the loop): picks and watch-topic matches.
  if (hitl.pick === 'MUST') s += 4;
  else if (hitl.pick === 'CONSIDER') s += 2;
  if (hitl.watchTag === 'MUST') s += 3;
  else if (hitl.watchTag === 'CONSIDER') s += 1.5;
  return Math.round(s * 100) / 100;
}
