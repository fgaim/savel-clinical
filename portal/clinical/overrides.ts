/**
 * Clinician overrides per rule, from the audit log: how often a rule's flags are dismissed rather
 * than acknowledged, and why. A high override rate with "Rule does not fit" or "Record incomplete"
 * reasons is a rule-validation signal (a likely false positive or a data gap); patient-specific
 * exceptions are not. Live data, unlike the ground-truth scores, so it works on a real caseload.
 *
 * Each flag counts once, by its latest decision in the window. Snoozes are deferrals, shown but not
 * part of the rate: override rate = dismissed / (acknowledged + dismissed).
 */
import { prisma } from '@/lib/prisma';
import { byRuleId } from '@/clinical/rules/backtest';
import { reasonSignal, type ReasonSignal } from '@/clinical/dismissal';

type Decision = 'acknowledge' | 'dismiss' | 'snooze';
export type RuleOverrides = {
  ruleId: string;
  acknowledged: number;
  dismissed: number;
  snoozed: number;
  overrideRate: number | null;
  /** Dismissals by reason code ('none' for free-text dismissals made before structured reasons). */
  reasons: Record<string, number>;
  signals: Record<ReasonSignal, number>;
};
export type OverrideStats = { days: number; since: Date; flags: number; synthetic: number; perRule: RuleOverrides[]; total: Omit<RuleOverrides, 'ruleId'> };

const emptySignals = (): Record<ReasonSignal, number> => ({ exception: 0, handled: 0, rule: 0, data: 0, other: 0 });
const blank = () => ({ acknowledged: 0, dismissed: 0, snoozed: 0, overrideRate: null as number | null, reasons: {} as Record<string, number>, signals: emptySignals() });

export async function overrideStats(days = 90, now = new Date()): Promise<OverrideStats> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const rows = await prisma.auditLog.findMany({
    where: { action: { in: ['flag.acknowledge', 'flag.dismiss', 'flag.snooze', 'flag.reopen'] }, at: { gte: since, lte: now }, target: { startsWith: 'flag:' } },
    select: { target: true, action: true, payload: true, at: true },
    orderBy: { at: 'asc' },
  });
  // Latest decision per flag; a reopen cancels the decision before it.
  const latest = new Map<string, { action: Decision; payload: Record<string, unknown> }>();
  for (const r of rows) {
    const id = r.target!.slice(5);
    const a = r.action.slice(5);
    if (a === 'reopen') latest.delete(id);
    else latest.set(id, { action: a as Decision, payload: (r.payload ?? {}) as Record<string, unknown> });
  }
  // Only flags that still exist (a regenerated cohort removes its flags; their old audit entries stay).
  const ids = [...latest.keys()];
  const flags = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 5000) {
    for (const f of await prisma.clinicalFlag.findMany({ where: { id: { in: ids.slice(i, i + 5000) } }, select: { id: true, ruleId: true } })) flags.set(f.id, f.ruleId);
  }
  const per = new Map<string, ReturnType<typeof blank>>();
  const total = blank();
  let synthetic = 0;
  for (const [id, d] of latest) {
    const ruleId = flags.get(id);
    if (!ruleId) continue;
    if (d.payload.synthetic) synthetic++;
    const r = per.get(ruleId) ?? blank();
    per.set(ruleId, r);
    for (const t of [r, total]) {
      if (d.action === 'acknowledge') t.acknowledged++;
      else if (d.action === 'snooze') t.snoozed++;
      else {
        t.dismissed++;
        const code = typeof d.payload.reasonCode === 'string' ? d.payload.reasonCode : null;
        t.reasons[code ?? 'none'] = (t.reasons[code ?? 'none'] ?? 0) + 1;
        t.signals[reasonSignal(code)]++;
      }
    }
  }
  const rate = (t: ReturnType<typeof blank>) => ({ ...t, overrideRate: t.acknowledged + t.dismissed ? Math.round((t.dismissed / (t.acknowledged + t.dismissed)) * 1000) / 1000 : null });
  return {
    days,
    since,
    flags: [...latest.keys()].filter((id) => flags.has(id)).length,
    synthetic,
    perRule: [...per.entries()].sort(([a], [b]) => byRuleId(a, b)).map(([ruleId, t]) => ({ ruleId, ...rate(t) })),
    total: rate(total),
  };
}
