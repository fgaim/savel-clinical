/**
 * Synthetic clinician review history for the demo (Prepare demo content), so the per-rule override
 * rate on the Evaluation page has something to show before real clinicians use the system.
 *
 * Decisions follow the ground truth, not the rules: a flag the simulator's latent state does not
 * support (a false positive) is usually dismissed as "rule does not fit", "already addressed" or
 * "record incomplete"; a true one is usually acknowledged, sometimes dismissed for a patient-specific
 * exception. Every entry is marked: the flag's note reads "Synthetic demo review" and the audit
 * payload carries synthetic: true, which the Evaluation page counts and shows.
 *
 * Patients on the demo script (patient accounts, visits in the next days) are left untouched, so
 * their flags stay open for the walkthrough. Deterministic per flag id; runs once per rule, so a
 * rule activated later (a new rule-set version) gets its history on the next run.
 */
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { labelActiveAt } from '@/clinical/eval/labels';
import type { PatientGroundTruth } from '@/clinical/types';
import type { DismissReasonCode } from '@/clinical/dismissal';

export const SYNTHETIC_REVIEW_NOTE = 'Synthetic demo review';
const SHARE = 0.3; // of eligible open flags
const WINDOW_DAYS = 90;

/** Uniform [0, 1) from a string and a salt (FNV-1a). */
function u(s: string, salt: number) {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
const pick = <T,>(x: number, table: [T, number][]): T => {
  let acc = 0;
  for (const [v, w] of table) if (x < (acc += w)) return v;
  return table.at(-1)![0];
};

const FALSE_POSITIVE: [DismissReasonCode, number][] = [['disagree_with_rule', 0.4], ['already_addressed', 0.3], ['insufficient_data', 0.25], ['other', 0.05]];
const TRUE_POSITIVE: [DismissReasonCode, number][] = [['patient_preference', 0.4], ['contraindication', 0.2], ['adverse_reaction', 0.15], ['already_addressed', 0.25]];

export async function seedSyntheticReviews(protectedPatientIds: string[], now = new Date()): Promise<{ reviewed: number; dismissed: number; skipped?: string }> {
  const seeded = (await prisma.clinicalFlag.findMany({ where: { reviewReason: SYNTHETIC_REVIEW_NOTE }, select: { ruleId: true }, distinct: ['ruleId'] })).map((f) => f.ruleId);
  const clinicians = await prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['CLINICIAN', 'CLINICAL_LEAD'] } }, select: { id: true } });
  if (!clinicians.length) return { reviewed: 0, dismissed: 0, skipped: 'no clinicians' };
  const clinicianIds = new Set(clinicians.map((c) => c.id));
  const flags = await prisma.clinicalFlag.findMany({
    where: { status: 'OPEN', severity: { not: 'INFO' }, patientId: { notIn: protectedPatientIds }, ruleId: { notIn: seeded } },
    select: { id: true, ruleId: true, ruleVersion: true, patientId: true, openedAt: true, patient: { select: { groundTruth: true, primaryClinicianId: true } } },
  });
  const from = now.getTime() - WINDOW_DAYS * 86_400_000;
  const updates: Prisma.PrismaPromise<unknown>[] = [];
  const entries: Prisma.AuditLogCreateManyInput[] = [];
  let dismissed = 0;
  for (const f of flags) {
    if (u(f.id, 1) >= SHARE) continue;
    const gt = f.patient.groundTruth as unknown as PatientGroundTruth;
    const labelled = (gt.labels ?? []).some((l) => l.ruleId === f.ruleId);
    const truePositive = !labelled && f.ruleId === 'R1' ? true : labelActiveAt(gt, f.ruleId, now);
    const dismiss = u(f.id, 2) < (truePositive ? 0.12 : 0.7);
    const reasonCode = dismiss ? pick(u(f.id, 3), truePositive ? TRUE_POSITIVE : FALSE_POSITIVE) : null;
    const start = Math.max(from, f.openedAt.getTime());
    const at = new Date(start + u(f.id, 4) * Math.max(0, now.getTime() - start));
    const reviewer = f.patient.primaryClinicianId && clinicianIds.has(f.patient.primaryClinicianId) ? f.patient.primaryClinicianId : clinicians[Math.floor(u(f.id, 5) * clinicians.length)]!.id;
    const status = dismiss ? 'DISMISSED' : 'ACKNOWLEDGED';
    updates.push(prisma.clinicalFlag.update({ where: { id: f.id }, data: { status, reviewedById: reviewer, reviewedAt: at, reviewReason: SYNTHETIC_REVIEW_NOTE, reviewReasonCode: reasonCode } }));
    entries.push({ actorId: reviewer, action: dismiss ? 'flag.dismiss' : 'flag.acknowledge', target: `flag:${f.id}`, at, payload: { ruleId: f.ruleId, ruleVersion: f.ruleVersion, patientId: f.patientId, reason: SYNTHETIC_REVIEW_NOTE, ...(reasonCode ? { reasonCode } : {}), synthetic: true } });
    if (dismiss) dismissed++;
  }
  for (let i = 0; i < updates.length; i += 500) await prisma.$transaction(updates.slice(i, i + 500));
  if (entries.length) await prisma.auditLog.createMany({ data: entries });
  return { reviewed: entries.length, dismissed };
}
