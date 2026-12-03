/**
 * Running the rules over patients and reconciling flags (spec §4.4, §4.8). Deterministic: no LLM.
 *
 * One flag per patient and rule. Each run:
 *   - a rule that fires opens a flag, or updates the open one (values, triggering data);
 *   - a DISMISSED or SNOOZED flag reopens only when its triggering data changed, or the snooze ended;
 *   - a flag whose rule no longer fires is RESOLVED by the engine (never deleted);
 *   - every change is audited, stamped with the rule-set version that produced it.
 */
import { createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notify';
import { getSetting } from '@/lib/settings';
import type { Prisma } from '@/generated/prisma/client';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import { activeRuleset } from '@/clinical/rules/active';
import { loadDrugMonitoring, type RulesetConfig } from '@/clinical/config-loader';
import { snapshotBatches } from '@/clinical/data/snapshot';
import type { EvaluatedFlag, PatientTimelineSnapshot } from '@/clinical/types';

export const dataKey = (f: EvaluatedFlag) => createHash('sha256').update([...f.triggeringEventIds].sort().join('|')).digest('hex').slice(0, 16);

export type RunSummary = { patients: number; opened: number; updated: number; reopened: number; resolved: number; version: string; ms: number };

/** Evaluate and reconcile. `patientIds` omitted: the whole cohort. `quiet`: no notifications (seeding). */
export async function runRules(opts: { patientIds?: string[]; referenceDate?: Date; quiet?: boolean; actorId?: string | null; onProgress?: (done: number) => void } = {}): Promise<RunSummary> {
  const started = Date.now();
  const { version, config } = await activeRuleset();
  const dm = loadDrugMonitoring();
  const ref = opts.referenceDate ?? new Date();
  const notifyRed = !opts.quiet && (await getSetting<boolean>('clinical.flagRedNotify'));
  const sum: RunSummary = { patients: 0, opened: 0, updated: 0, reopened: 0, resolved: 0, version, ms: 0 };
  for await (const batch of snapshotBatches({ ids: opts.patientIds, active: true })) {
    await reconcileBatch(batch, config, dm, ref, sum, notifyRed);
    sum.patients += batch.length;
    opts.onProgress?.(sum.patients);
  }
  sum.ms = Date.now() - started;
  await audit(opts.actorId ?? null, 'rules.run', opts.patientIds?.length === 1 ? `patient:${opts.patientIds[0]}` : 'patients:cohort', { ...sum });
  return sum;
}

async function reconcileBatch(batch: PatientTimelineSnapshot[], config: RulesetConfig, dm: ReturnType<typeof loadDrugMonitoring>, ref: Date, sum: RunSummary, notifyRed: boolean) {
  const ids = batch.map((p) => p.id);
  const existing = await prisma.clinicalFlag.findMany({ where: { patientId: { in: ids } }, select: { id: true, patientId: true, ruleId: true, status: true, dataKey: true, snoozedUntil: true, severity: true } });
  const byKey = new Map(existing.map((f) => [`${f.patientId}|${f.ruleId}`, f]));
  const creates: Prisma.ClinicalFlagCreateManyInput[] = [];
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  const newRed: { patientId: string; title: string }[] = [];
  const seen = new Set<string>();
  for (const p of batch) {
    for (const f of evaluatePatientRules(p, ref, config, dm)) {
      const key = `${p.id}|${f.ruleId}`;
      seen.add(key);
      const dk = dataKey(f);
      const data = {
        ruleVersion: f.ruleVersion, ruleName: f.ruleName, ruleValidationStatus: f.ruleValidationStatus, severity: f.severity, title: f.title, promptForReview: f.promptForReview,
        citationKey: f.citationKey, citationText: f.citationText, triggeringEventIds: f.triggeringEventIds, computedValues: f.computedValues as Prisma.InputJsonValue,
        onsetAt: f.onsetAt ? new Date(f.onsetAt) : null, dataKey: dk, evaluatedAt: ref,
      };
      const cur = byKey.get(key);
      if (!cur) {
        // On the first (quiet) run over a seeded cohort, a flag "opened" when its condition began.
        creates.push({ patientId: p.id, ruleId: f.ruleId, ...data, status: 'OPEN', openedAt: notifyRed || !f.onsetAt ? ref : new Date(Math.min(ref.getTime(), new Date(f.onsetAt).getTime())) });
        sum.opened++;
        if (f.severity === 'RED') newRed.push({ patientId: p.id, title: f.title });
        continue;
      }
      const changed = cur.dataKey !== dk;
      const snoozeOver = cur.status === 'SNOOZED' && (!cur.snoozedUntil || cur.snoozedUntil <= ref);
      const reopen = cur.status === 'RESOLVED' || ((cur.status === 'DISMISSED' || cur.status === 'SNOOZED') && changed) || snoozeOver;
      if (reopen) {
        ops.push(prisma.clinicalFlag.update({ where: { id: cur.id }, data: { ...data, status: 'OPEN', openedAt: ref, snoozedUntil: null, resolvedAt: null, reviewedAt: null, reviewedById: null, reviewReason: null, reviewReasonCode: null, explanation: changed ? null : undefined } }));
        sum.reopened++;
        if (f.severity === 'RED') newRed.push({ patientId: p.id, title: f.title });
      } else if (changed || cur.severity !== f.severity) {
        ops.push(prisma.clinicalFlag.update({ where: { id: cur.id }, data: { ...data, explanation: null } }));
        sum.updated++;
      } else {
        ops.push(prisma.clinicalFlag.update({ where: { id: cur.id }, data: { evaluatedAt: ref, ruleVersion: f.ruleVersion, ruleValidationStatus: f.ruleValidationStatus, computedValues: f.computedValues as Prisma.InputJsonValue } }));
      }
    }
  }
  for (const f of existing) {
    if (!seen.has(`${f.patientId}|${f.ruleId}`) && f.status !== 'RESOLVED') {
      ops.push(prisma.clinicalFlag.update({ where: { id: f.id }, data: { status: 'RESOLVED', resolvedAt: ref } }));
      sum.resolved++;
    }
  }
  if (creates.length) await prisma.clinicalFlag.createMany({ data: creates });
  for (let i = 0; i < ops.length; i += 200) await prisma.$transaction(ops.slice(i, i + 200));
  if (notifyRed && newRed.length) {
    const owners = await prisma.patient.findMany({ where: { id: { in: [...new Set(newRed.map((r) => r.patientId))] } }, select: { id: true, givenName: true, familyName: true, primaryClinicianId: true } });
    const flags = await prisma.clinicalFlag.findMany({ where: { patientId: { in: owners.map((o) => o.id) }, severity: 'RED', status: 'OPEN' }, select: { id: true, patientId: true, title: true } });
    for (const r of newRed) {
      const o = owners.find((x) => x.id === r.patientId);
      const fl = flags.find((x) => x.patientId === r.patientId && x.title === r.title);
      if (o?.primaryClinicianId) await notify([o.primaryClinicianId], { type: 'FLAG_RED', title: `Red flag: ${r.title}`, body: `${o.givenName} ${o.familyName} (${o.id})`, href: fl ? `/flags/${fl.id}` : `/patients/${o.id}` });
    }
  }
}
