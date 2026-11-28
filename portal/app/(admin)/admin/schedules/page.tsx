import { CalendarClock, Play, CheckCircle2, XCircle } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { getSetting } from '@/lib/settings';
import { SCHEDULES, WEEKDAYS, scheduleStatus, parseSimpleCron, asmaraTime, everyLabel } from '@/lib/schedules';
import { runSchedule } from '@/app/actions';
import { BriefScheduleForm } from '@/components/brief-schedule-form';
import { Toast } from '@/components/toast';
import { PageHeader } from '@/components/ui';
import { Ago, When } from '@/components/when';

const RAN: Record<string, string> = { tick: 'Collection and triage started.', network: 'Network analysis started.', 'brief-daily': 'A daily brief is being written. It is not emailed.', 'brief-weekly': 'A weekly digest is being written. It is not emailed.', brief: 'A brief is being written. It is not emailed.' };

export default async function Schedules({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; ran?: string }> }) {
  await requireAuth('ADMIN');
  const [sp, status, daily, weekly] = await Promise.all([searchParams, scheduleStatus(), getSetting<string>('schedule.dailyBrief'), getSetting<string>('schedule.weeklyBrief')]);
  const cron = { 'schedule.dailyBrief': daily, 'schedule.weeklyBrief': weekly } as const;
  return (
    <>
      <PageHeader title="Schedules" subtitle="The work erena does on its own, when it last ran and when it runs next. Times are UTC; Asmara is UTC+3 all year." icon={CalendarClock} />
      {sp.saved && <Toast>Saved. The new time applies from the next run.</Toast>}
      {sp.ran && <Toast variant="info">{RAN[sp.ran] ?? 'Started.'} Refresh in a minute to see it under Last run.</Toast>}
      {sp.error && <Toast variant="error">{sp.error}</Toast>}
      <div className="space-y-3">
        {SCHEDULES.map((s) => {
          const st = status.find((x) => x.key === s.key);
          const pattern = s.setting ? cron[s.setting] : null;
          const simple = pattern ? parseSimpleCron(pattern) : null;
          return (
            <section key={s.key} className="panel p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{s.label}</h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">{s.what}</p>
                </div>
                <form action={runSchedule}><input type="hidden" name="key" value={s.key} /><button className="btn h-8"><Play className="h-3.5 w-3.5" />Run now</button></form>
              </div>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="label">When</dt>
                  <dd className="mt-0.5">{s.everyMs ? everyLabel(s.everyMs) : simple ? `${simple.weekday !== undefined ? `${WEEKDAYS[simple.weekday]}s` : 'Every day'} at ${simple.time} UTC (${asmaraTime(simple.time)} Asmara)` : <code>{pattern}</code>}</dd>
                </div>
                <div>
                  <dt className="label">Last run</dt>
                  <dd className="mt-0.5">{st?.last ? (
                    <span className={`inline-flex items-center gap-1 ${st.last.ok ? '' : 'text-destructive'}`} title={st.last.error ?? undefined}>
                      {st.last.ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <XCircle className="h-3.5 w-3.5" />}<Ago date={st.last.at} />{st.last.ok ? '' : ': failed'}
                    </span>
                  ) : <span className="text-muted-foreground">No recent run</span>}</dd>
                </div>
                <div>
                  <dt className="label">Next run</dt>
                  <dd className="mt-0.5">{st?.next ? <When date={st.next} time /> : <span className="text-muted-foreground">Not registered: is the worker running?</span>}</dd>
                </div>
              </dl>
              {s.setting && (
                <div className="mt-3 border-t border-border pt-3">
                  <BriefScheduleForm kind={s.key as 'brief-daily' | 'brief-weekly'} pattern={pattern} back="/admin/schedules" />
                </div>
              )}
            </section>
          );
        })}
      </div>
      <p className="mt-4 text-sm text-muted-foreground">How often each source is collected is set per source under <a className="text-primary hover:underline" href="/admin/sources">Sources</a>. A brief run with <span className="font-medium">Run now</span> is not emailed, so members do not receive it twice.</p>
    </>
  );
}
