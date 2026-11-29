/** Ground-truth label helpers for evaluation (clinical/types.ts GroundTruthLabel). */
import type { PatientGroundTruth } from '@/clinical/types';

/** Whether a rule's labelled condition holds at a date. */
export function labelActiveAt(gt: PatientGroundTruth, ruleId: string, at: Date): boolean {
  const t = at.getTime();
  return (gt.labels ?? []).some((l) => l.ruleId === ruleId && new Date(l.onsetDate).getTime() <= t && (!l.endDate || new Date(l.endDate).getTime() > t));
}

/** Label episodes of a rule that start within [from, to). */
export function episodesStarting(gt: PatientGroundTruth, ruleId: string, from: Date, to: Date) {
  return (gt.labels ?? []).filter((l) => l.ruleId === ruleId && new Date(l.onsetDate) >= from && new Date(l.onsetDate) < to);
}

/**
 * The dates rules are scored at: today and every 28 days back over the past year (13 dates),
 * pooled. A condition that lasts weeks (R2, R7) has a dozen cases on any one day; pooling over
 * the year scores it on hundreds, so precision and recall are stable enough to compare versions.
 */
export function scoringDates(now: Date, count = 13, stepDays = 28): Date[] {
  return Array.from({ length: count }, (_, i) => new Date(now.getTime() - i * stepDays * 86_400_000));
}
