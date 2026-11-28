import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Bot, Workflow, BadgeCheck, Archive, Mail, RotateCcw, Info, ToggleRight, Wallet, Newspaper, CalendarClock } from 'lucide-react';
import { PARENT_TASK, describeSettings, getSetting, type ModelTask } from '@/lib/settings';
import { availableModels, globalSpend } from '@/lib/spend';
import { budgetState } from '@/lib/budget';
import { parseSimpleCron, asmaraTime, WEEKDAYS } from '@/lib/schedules';
import { prisma } from '@/lib/prisma';
import { configGroupBySlug } from '@/lib/config-groups';
import { saveConfig, resetConfig } from '@/app/actions';
import { Toast } from '@/components/toast';
import { Badge, SectionPanel } from '@/components/ui';
import { BriefScheduleForm } from '@/components/brief-schedule-form';

const ICONS = { features: ToggleRight, models: Bot, budget: Wallet, briefs: Newspaper, pipeline: Workflow, publishing: BadgeCheck, evidence: Archive, email: Mail };
const SOURCE_CLS: Record<string, string> = { portal: 'bg-primary/15 text-primary', environment: 'bg-sky-500/15 text-sky-700 dark:text-sky-300', default: 'bg-muted text-muted-foreground' };

const TASK_NAME: Partial<Record<ModelTask, string>> = { writer: 'writing', verifier: 'citation-verifier', triage: 'triage' };
const usd = (n: number) => `$${n.toFixed(2)}`;

/** What a blank task model falls back to: the task it split from, else the primary. */
function blankModel(key: string): string {
  const parent = PARENT_TASK[key.replace('llm.model.', '') as ModelTask];
  return parent ? `Use the ${TASK_NAME[parent]} model` : 'Use the primary model';
}

export default async function ConfigGroupPage({ params, searchParams }: { params: Promise<{ group: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  const [{ group: slug }, sp] = await Promise.all([params, searchParams]);
  if (slug === 'schedules') redirect('/admin/schedules'); // moved
  const g = configGroupBySlug(slug);
  if (!g) notFound();
  const isModels = g.slug === 'models';
  const isBudget = g.slug === 'budget';
  const [settings, models, spend, budget] = await Promise.all([
    describeSettings(),
    isModels ? availableModels() : Promise.resolve([]),
    isBudget ? globalSpend() : Promise.resolve(null),
    isBudget ? budgetState() : Promise.resolve(null),
  ]);
  const defs = settings.filter((s) => s.group === g.id);
  return (
    <>
      {sp.saved && <Toast>{sp.saved === 'reset' ? 'Setting reset to its default.' : 'Saved.'}</Toast>}
      {sp.error && <Toast variant="error">{sp.error}</Toast>}
      {g.slug === 'briefs' && <BriefTimes />}
      <form action={saveConfig}>
        <input type="hidden" name="group" value={g.id} />
        <SectionPanel icon={ICONS[g.slug]} title={g.id} text={g.text}>
          {isModels && !models.length && (
            <div className="mb-4 flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>LMGuard is unreachable, so models cannot be changed right now.</span>
            </div>
          )}
          {budget && (
            <div className="mb-4 space-y-2 rounded-lg bg-muted/50 p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span><span className="font-semibold tabular-nums">{usd(budget.spend)}</span> spent on AI this month{budget.budget !== null ? <> of <span className="tabular-nums">{usd(budget.budget)}</span></> : ' (no monthly budget set)'}</span>
                <Link className="text-xs text-primary hover:underline" href="/admin/spend">Spend by task and model</Link>
              </div>
              {budget.budget !== null && (
                <div className="h-2 overflow-hidden rounded-full bg-border" role="meter" aria-valuemin={0} aria-valuemax={budget.budget} aria-valuenow={budget.spend} aria-label="Share of the monthly budget spent">
                  <div className={`h-full ${budget.reached ? 'bg-destructive' : budget.spend >= (budget.budget * budget.alertPercent) / 100 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${Math.min(100, (budget.spend / budget.budget) * 100)}%` }} />
                </div>
              )}
              {budget.reached && <p className="text-xs text-destructive">The budget is spent: AI work is paused until next month, or until you raise it below.</p>}
              <p className="text-xs text-muted-foreground">LMGuard&apos;s ceiling above this: {spend ? `${usd(spend.spend)} of ${spend.maxBudget !== null ? usd(spend.maxBudget) : 'no limit'} per 30 days` : 'unavailable right now'}, set in <code>lmguard/config.yaml</code>.</p>
            </div>
          )}
          <div className="divide-y divide-border">
            {defs.map((d) => (
              <div key={d.key} className="grid gap-2 py-3 md:grid-cols-[1fr_18rem] md:items-center">
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium">{d.label}<Badge cls={SOURCE_CLS[d.source]}>{d.source}</Badge></div>
                  <p className="text-xs text-muted-foreground">{d.help}{d.env ? <> · env <code>{d.env}</code></> : null}</p>
                </div>
                <div className="flex items-center gap-2">
                  {d.kind === 'boolean' ? (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" name={d.key} defaultChecked={d.value === true} className="h-4 w-4 accent-[var(--primary)]" />{d.key.startsWith('features.') ? 'Add to sidebar' : 'Enabled'}</label>
                  ) : d.kind === 'model' || d.kind === 'model-optional' ? (
                    <select className="input" name={d.key} defaultValue={String(d.value)} disabled={!models.length}>
                      {d.kind === 'model-optional' && <option value="">{blankModel(d.key)}</option>}
                      {[...new Set([...models, ...(d.value ? [String(d.value)] : [])])].map((m) => <option key={m} value={m}>{m}{!models.includes(m) ? ' (unavailable)' : ''}</option>)}
                    </select>
                  ) : d.kind === 'number' ? (
                    <label className="flex items-center gap-2 text-sm">
                      <input className="input w-28 tabular-nums" type="number" name={d.key} defaultValue={String(d.value)} min={d.min} max={d.max} step="any" required={!d.optional} placeholder={d.optional ? 'None' : undefined} />
                      {d.unit && <span className="text-muted-foreground">{d.unit}</span>}
                    </label>
                  ) : (
                    <input className="input font-mono" name={d.key} defaultValue={String(d.value)} />
                  )}
                  {d.source === 'portal' && <button formAction={resetConfig} name="key" value={d.key} className="btn btn-ghost px-2" title="Reset to environment/default" aria-label={`Reset ${d.label}`}><RotateCcw className="h-4 w-4" /></button>}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end"><button className="btn btn-primary">Save {g.id.toLowerCase()}</button></div>
        </SectionPanel>
      </form>
    </>
  );
}

/** When briefs are written, and who gets them by email: the same schedule forms as Admin → Schedules. */
async function BriefTimes() {
  const [daily, weekly, members, memberWeekly, subsDaily, subsWeekly] = await Promise.all([
    getSetting<string>('schedule.dailyBrief'), getSetting<string>('schedule.weeklyBrief'),
    prisma.user.count({ where: { status: 'ACTIVE', emailBriefs: true } }), prisma.user.count({ where: { status: 'ACTIVE', emailWeeklyBrief: true } }),
    prisma.subscriber.count({ where: { status: 'ACTIVE', daily: true } }), prisma.subscriber.count({ where: { status: 'ACTIVE', weekly: true } }),
  ]);
  const when = (cron: string) => {
    const s = parseSimpleCron(cron);
    return s ? `${s.weekday !== undefined ? `${WEEKDAYS[s.weekday]}s` : 'Every day'} at ${s.time} UTC (${asmaraTime(s.time)} Asmara)` : cron;
  };
  const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const rows = [
    { kind: 'brief-daily' as const, title: 'Daily brief', cron: daily, who: `Emailed to ${n(members, 'member')} and ${n(subsDaily, 'subscriber')}, after the correction time below.` },
    { kind: 'brief-weekly' as const, title: 'Weekly digest', cron: weekly, who: `Emailed to ${n(memberWeekly, 'member')} when it is written; reaches ${n(subsWeekly, 'subscriber')} once an editor approves it.` },
  ];
  return (
    <SectionPanel icon={CalendarClock} title="When briefs are written" text="Times are UTC; Asmara is UTC+3 all year. Admin → Schedules shows the last and next runs." className="mb-4">
      <div className="divide-y divide-border">
        {rows.map((r) => (
          <div key={r.kind} className="grid gap-3 py-3 md:grid-cols-[1fr_auto] md:items-end">
            <div>
              <div className="text-sm font-medium">{r.title}: {when(r.cron)}</div>
              <p className="text-xs text-muted-foreground">{r.who}</p>
            </div>
            <BriefScheduleForm kind={r.kind} pattern={r.cron} back="/admin/config/briefs" />
          </div>
        ))}
      </div>
    </SectionPanel>
  );
}
