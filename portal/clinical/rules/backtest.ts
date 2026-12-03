/**
 * Backtesting a rule-set version before approval: run it and the active version over the whole
 * cohort and compare. The reviewer sees how many flags the change adds and removes per rule today,
 * and how precision and recall against the synthetic ground truth move, pooled over the scoring
 * dates of the past year (eval/labels.ts). Deterministic; the cohort is read once.
 */
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import type { Prisma } from '@/generated/prisma/client';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import { activeRuleset } from '@/clinical/rules/active';
import { loadDrugMonitoring, parseRulesetYaml } from '@/clinical/config-loader';
import { snapshotBatches } from '@/clinical/data/snapshot';
import { labelActiveAt, scoringDates } from '@/clinical/eval/labels';

/** R1, R2 … R10, R11: rule ids in numeric order (not text order). */
export const byRuleId = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

export type Backtest = {
  at: string;
  against: string;
  /** Precision and recall are pooled over this many dates (absent in backtests before pooling). */
  dates?: number;
  byRule: { ruleId: string; before: number; after: number; added: number; removed: number; precisionBefore: number | null; precisionAfter: number | null; recallBefore: number | null; recallAfter: number | null }[];
  added: number;
  removed: number;
  patients: number;
};

export async function backtestRuleSet(ruleSetId: string): Promise<Backtest> {
  const rs = await prisma.ruleSet.findUniqueOrThrow({ where: { id: ruleSetId } });
  const draft = parseRulesetYaml(rs.yaml);
  const active = await activeRuleset();
  const dm = loadDrugMonitoring();
  const ref = new Date();
  const ruleIds = [...new Set([...draft.rules, ...active.config.rules].map((r) => r.id))].sort(byRuleId);
  const acc = new Map(ruleIds.map((id) => [id, { before: 0, after: 0, added: 0, removed: 0, tpB: 0, fpB: 0, tpA: 0, fpA: 0, pos: 0 }]));
  let patients = 0;
  for await (const batch of snapshotBatches({ groundTruth: true })) {
    for (const p of batch) {
      patients++;
      const gt = p.groundTruth;
      const truth = (p.groundTruth = undefined, gt); // never hand ground truth to the engine
      for (const at of scoringDates(ref)) {
        const today = at.getTime() === ref.getTime();
        const b = new Set(evaluatePatientRules(p, at, active.config, dm).map((f) => f.ruleId));
        const a = new Set(evaluatePatientRules(p, at, draft, dm).map((f) => f.ruleId));
        for (const id of ruleIds) {
          const s = acc.get(id)!;
          const pos = truth ? labelActiveAt(truth, id, at) : false;
          if (pos) s.pos++;
          if (b.has(id)) pos ? s.tpB++ : s.fpB++;
          if (a.has(id)) pos ? s.tpA++ : s.fpA++;
          if (!today) continue;
          if (b.has(id)) s.before++;
          if (a.has(id)) s.after++;
          if (a.has(id) && !b.has(id)) s.added++;
          if (b.has(id) && !a.has(id)) s.removed++;
        }
      }
    }
  }
  const ratio = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 1000 : null);
  const out: Backtest = {
    at: ref.toISOString(), against: active.version, dates: scoringDates(ref).length, patients,
    byRule: ruleIds.map((id) => { const s = acc.get(id)!; return { ruleId: id, before: s.before, after: s.after, added: s.added, removed: s.removed, precisionBefore: id === 'R1' ? null : ratio(s.tpB, s.tpB + s.fpB), precisionAfter: id === 'R1' ? null : ratio(s.tpA, s.tpA + s.fpA), recallBefore: id === 'R1' ? null : ratio(s.tpB, s.pos), recallAfter: id === 'R1' ? null : ratio(s.tpA, s.pos) }; }),
    added: [...acc.values()].reduce((x, s) => x + s.added, 0),
    removed: [...acc.values()].reduce((x, s) => x + s.removed, 0),
  };
  await prisma.ruleSet.update({ where: { id: ruleSetId }, data: { backtest: out as unknown as Prisma.InputJsonValue } });
  await audit(null, 'ruleset.backtest', `ruleset:${ruleSetId}`, { added: out.added, removed: out.removed, against: out.against });
  return out;
}
