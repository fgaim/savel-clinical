/**
 * erena's monthly AI budget (Admin → Configuration → Budget). Spend is our own metering
 * (LlmUsage.costUsd, the cost LMGuard reports per call), counted per calendar month in UTC. Once
 * the budget is spent, AI calls are refused as "unavailable", so work waits and resumes rather
 * than failing: next month, or as soon as an admin raises the budget. LMGuard's own cap
 * (lmguard/config.yaml) stays the hard ceiling above it.
 */
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/queue';
import { notify } from '@/lib/notify';
import { settingNumber } from '@/lib/settings';
import { createLogger } from '@/lib/logger';

const log = createLogger('budget');
const CHECK_MS = 60_000;

export const monthStart = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/** What Savel Clinical has spent on AI this calendar month (UTC), in USD. */
export async function monthSpend(now = new Date()): Promise<number> {
  const r = await prisma.llmUsage.aggregate({ where: { at: { gte: monthStart(now) } }, _sum: { costUsd: true } });
  return r._sum.costUsd ?? 0;
}

export type BudgetState = { budget: number | null; spend: number; alertPercent: number; reached: boolean };

export async function budgetState(now = new Date()): Promise<BudgetState> {
  const [budget, alert, spend] = await Promise.all([settingNumber('budget.monthlyUsd'), settingNumber('budget.alertPercent'), monthSpend(now)]);
  return { budget, spend, alertPercent: alert ?? 80, reached: budget !== null && spend >= budget };
}

let checked: { at: number; ok: boolean } | null = null;

/**
 * Whether an AI call may go ahead. Checked at most once a minute per process, so a raised budget
 * takes effect within a minute. Warns the admins once a month when spend passes the alert share,
 * and once when the budget is reached.
 */
export async function withinBudget(): Promise<boolean> {
  if (checked && Date.now() - checked.at < CHECK_MS) return checked.ok;
  try {
    const s = await budgetState();
    checked = { at: Date.now(), ok: !s.reached };
    if (s.budget !== null) await warnOnce(s);
  } catch (e) {
    // The budget check must never stop work on its own failure: LMGuard's cap still applies.
    log.warn({ err: (e as Error).message }, 'budget check failed; allowing the call');
    checked = { at: Date.now(), ok: true };
  }
  return checked.ok;
}

async function warnOnce(s: BudgetState) {
  const month = monthStart().toISOString().slice(0, 7);
  const usd = (n: number) => `$${n.toFixed(2)}`;
  const once = async (what: string) => (await redis().set(`clinical:budget:${what}:${month}`, '1', 'EX', 40 * 86_400, 'NX')) === 'OK';
  const admins = async () => (await prisma.user.findMany({ where: { status: 'ACTIVE', role: 'ADMIN' }, select: { id: true } })).map((a) => a.id);
  if (s.reached && (await once('reached'))) {
    await notify(await admins(), { type: 'SYSTEM', title: 'The monthly AI budget is spent: AI work is paused', body: `${usd(s.spend)} of ${usd(s.budget!)} this month. Triage, drafts, fact-checks and briefs wait until next month, or until the budget is raised.`, href: '/admin/config/budget' });
  } else if (!s.reached && s.spend >= (s.budget! * s.alertPercent) / 100 && (await once('alert'))) {
    await notify(await admins(), { type: 'SYSTEM', title: `AI spend has passed ${s.alertPercent}% of this month's budget`, body: `${usd(s.spend)} of ${usd(s.budget!)}. At the budget, AI work pauses until next month or until it is raised.`, href: '/admin/config/budget' });
  }
}

/** For tests: forget the last check. */
export function resetBudgetCheck() {
  checked = null;
}
