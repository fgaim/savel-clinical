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
