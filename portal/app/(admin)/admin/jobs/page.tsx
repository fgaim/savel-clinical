import Link from 'next/link';
import { Activity, AlertTriangle, Clock, Loader2, RotateCcw } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { jobsOverview, type JobRow } from '@/lib/jobs';
import { retryJob, retryFailedJobs } from '@/app/actions';
import { PageHeader, SectionPanel, Stat } from '@/components/ui';
import { Toast } from '@/components/toast';
import { AutoRefresh } from '@/components/auto-refresh';
import { Ago } from '@/components/when';

/**
 * Background jobs (E164): everything the worker is doing or will do, across every queue, with
 * progress where a job reports it and a retry for failures. Refreshes itself while work runs.
 */
export default async function Jobs({ searchParams }: { searchParams: Promise<{ retried?: string; error?: string }> }) {
  const [, sp] = await Promise.all([requireAuth('ADMIN'), searchParams]);
  const { queues, running, waiting, failed } = await jobsOverview();
  const sum = (k: 'active' | 'waiting' | 'delayed' | 'failed') => queues.reduce((a, q) => a + q[k], 0);
  const busy = sum('active') + sum('waiting') > 0;
  return (
    <>
      {busy && <AutoRefresh everyMs={4_000} />}
      <PageHeader title="Background jobs" icon={Activity}
        subtitle={busy ? 'Work in progress. This page updates itself.' : 'Nothing running right now. Recurring work starts on its schedule.'} />
      {sp.retried && <Toast>{Number(sp.retried) ? `${sp.retried} job${sp.retried === '1' ? '' : 's'} queued to run again.` : 'Nothing to retry: it already ran again or is gone.'}</Toast>}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Running" value={sum('active')} tone="text-primary" />
        <Stat label="Waiting" value={sum('waiting')} />
        <Stat label="Scheduled later" value={sum('delayed')} />
        <Stat label="Failed (kept)" value={sum('failed')} tone={sum('failed') ? 'text-red-600' : undefined} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionPanel icon={Loader2} title="Running now" text={running.length ? undefined : 'Nothing is running.'}>
          {running.length > 0 && <ul className="divide-y divide-border">{running.map((j) => <JobLine key={`${j.queue}-${j.id}`} j={j} />)}</ul>}
        </SectionPanel>
        <SectionPanel icon={Clock} title="Up next" text={waiting.length ? 'Waiting for a free worker, or due later.' : 'Nothing waiting.'}>
          {waiting.length > 0 && <ul className="divide-y divide-border">{waiting.map((j) => <JobLine key={`${j.queue}-${j.id}`} j={j} />)}</ul>}
        </SectionPanel>
      </div>

      <SectionPanel className="mt-6" icon={AlertTriangle} title="Failed" text={failed.length ? 'Jobs that failed after their retries. “Stalled” means the worker stopped mid-job, usually during a restart; most recurring work simply runs again on its schedule.' : 'No failures kept.'}>
        {failed.length > 0 && <ul className="divide-y divide-border">{failed.slice(0, FAILED_SHOWN).map((j) => <JobLine key={`${j.queue}-${j.id}`} j={j} retry />)}</ul>}
        {sum('failed') > FAILED_SHOWN && <p className="mt-2 text-xs text-muted-foreground">The {FAILED_SHOWN} most recent of {sum('failed')} kept. Retry a whole queue below.</p>}
      </SectionPanel>

      <SectionPanel className="mt-6" icon={Activity} title="Queues" text="Each kind of background work has its own queue.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">Queue</th><th className="px-2 text-right font-medium">Running</th><th className="px-2 text-right font-medium">Waiting</th><th className="px-2 text-right font-medium">Later</th><th className="px-2 text-right font-medium">Failed</th><th className="px-2 text-right font-medium">Done (kept)</th><th /></tr></thead>
            <tbody className="divide-y divide-border">
              {queues.map((q) => (
                <tr key={q.key}>
                  <td className="py-2 pr-3"><span className="font-medium">{q.label}</span>{q.paused && <span className="ml-1.5 text-xs text-amber-600">paused</span>}<span className="block text-xs text-muted-foreground">{q.what}</span></td>
                  <td className={`px-2 text-right tabular-nums ${q.active ? 'font-semibold text-primary' : 'text-muted-foreground'}`}>{q.active}</td>
                  <td className={`px-2 text-right tabular-nums ${q.waiting ? '' : 'text-muted-foreground'}`}>{q.waiting}</td>
                  <td className="px-2 text-right tabular-nums text-muted-foreground">{q.delayed}</td>
                  <td className={`px-2 text-right tabular-nums ${q.failed ? 'text-red-600' : 'text-muted-foreground'}`}>{q.failed}</td>
                  <td className="px-2 text-right tabular-nums text-muted-foreground">{q.completed}</td>
                  <td className="pl-2 text-right">{q.failed > 0 && <form action={retryFailedJobs}><input type="hidden" name="queue" value={q.key} /><button className="btn h-7 px-2 text-xs" title={`Run the failed ${q.label.toLowerCase()} jobs again`}><RotateCcw className="h-3.5 w-3.5" />Retry all</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionPanel>
    </>
  );
}

/** "in 7 min", "in 5 h", "in 4 d": how long until a scheduled job is due. */
function inTime(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 90 ? `${m} min` : m < 36 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
}

const FAILED_SHOWN = 12;

const STATE: Record<JobRow['state'], string> = { active: 'started', waiting: 'queued', delayed: 'due', failed: 'failed' };

function JobLine({ j, retry }: { j: JobRow; retry?: boolean }) {
  const pct = j.progress?.total ? Math.round((100 * j.progress.done) / j.progress.total) : null;
  const when = j.state === 'delayed' ? j.runAt : j.at;
  return (
    <li className="flex items-start gap-3 py-2.5 text-sm">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{j.queue === 'factCheck' ? 'fact-check' : j.queue === 'draftVerify' ? 'draft check' : j.queue}</span>
          {j.href ? <Link className="truncate hover:underline" href={j.href}>{j.what}</Link> : <span className="truncate">{j.what}</span>}
        </div>
        {pct != null && (
          <div className="mt-1 flex items-center gap-2">
            <span className="h-1.5 w-full max-w-60 overflow-hidden rounded-full bg-muted"><span className="block h-full bg-primary transition-all" style={{ width: `${pct}%` }} /></span>
            <span className="text-xs text-muted-foreground tabular-nums">{j.progress!.done} of {j.progress!.total}</span>
          </div>
        )}
        {j.error && <p className="mt-0.5 line-clamp-2 text-xs text-red-700 dark:text-red-300" title={j.error}>{j.error}</p>}
      </div>
      <span className="shrink-0 text-xs text-muted-foreground">{STATE[j.state]} {when ? (j.state === 'delayed' && when > Date.now() ? `in ${inTime(when - Date.now())}` : <Ago date={new Date(when)} />) : null}{j.attempts > 1 ? ` · ${j.attempts} tries` : ''}</span>
      {retry && <form action={retryJob} className="shrink-0"><input type="hidden" name="queue" value={j.queue} /><input type="hidden" name="id" value={j.id} /><button className="btn h-7 px-2 text-xs"><RotateCcw className="h-3.5 w-3.5" />Retry</button></form>}
    </li>
  );
}
