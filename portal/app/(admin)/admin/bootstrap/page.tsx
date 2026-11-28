import Link from 'next/link';
import { History, RotateCcw, Play, Square, RefreshCw } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { bootstrapSources, runProgress, MAX_SPAN_DAYS, type RunStats } from '@/lib/pipeline/bootstrap';
import { startBootstrap, cancelBootstrap, retryFailedTriage } from '@/app/actions';
import { Toast } from '@/components/toast';
import { Badge, PageHeader, SectionPanel, timeAgo, ACTION_META } from '@/components/ui';
import type { Action, BootstrapStatus } from '@/generated/prisma/client';
import { Ago } from '@/components/when';

const ERRORS: Record<string, string> = {
  form: 'Pick a start and end date and at least one source.',
  window: `The window must end after it starts and span at most ${MAX_SPAN_DAYS} days.`,
  busy: 'Another run is still going. Wait for it to finish or cancel it.',
};
const STATUS: Record<BootstrapStatus, [string, string]> = {
  QUEUED: ['queued', 'bg-zinc-500/15'],
  COLLECTING: ['collecting', 'bg-sky-500/15 text-sky-700 dark:text-sky-300'],
  TRIAGING: ['triaging', 'bg-sky-500/15 text-sky-700 dark:text-sky-300'],
  ENRICHING: ['building digests', 'bg-sky-500/15 text-sky-700 dark:text-sky-300'],
  DONE: ['done', 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'],
  FAILED: ['failed', 'bg-red-500/15 text-red-700 dark:text-red-300'],
  CANCELLED: ['cancelled', 'bg-zinc-500/10 muted'],
};
const ACTIVE: BootstrapStatus[] = ['QUEUED', 'COLLECTING', 'TRIAGING', 'ENRICHING'];
const day = (d: Date) => d.toISOString().slice(0, 10);

export default async function Bootstrap({ searchParams }: { searchParams: Promise<{ error?: string; started?: string; retried?: string }> }) {
  await requireAuth('ADMIN');
  const [sp, sources, runs, failed] = await Promise.all([
    searchParams,
    bootstrapSources(),
    prisma.bootstrapRun.findMany({ orderBy: { createdAt: 'desc' }, take: 10, include: { createdBy: { select: { name: true, email: true } } } }),
    prisma.item.count({ where: { status: 'FAILED' } }),
  ]);
  const progress = new Map(await Promise.all(runs.filter((r) => !r.dryRun).map(async (r) => [r.id, await runProgress(r.id)] as const)));
  const busy = runs.some((r) => ACTIVE.includes(r.status));
  const now = new Date();
  return (
    <>
      <PageHeader title="Bootstrap" subtitle="Bring in the recent past, once. Posts are dated by when they were published, triaged after live posts, and never reach today's brief. Past the response window they get no drafts or fact-checks, but they fill in claims, stories, actors and narratives. Each past week gets an archive digest." icon={History}>
        <Link href="/admin/bootstrap" className="btn"><RefreshCw className="h-4 w-4" />Refresh</Link>
      </PageHeader>
      {sp.error && <Toast variant="error">{ERRORS[sp.error] ?? 'The run could not start.'}</Toast>}
      {sp.started && <Toast variant="info">Run {sp.started} started. Refresh to follow it.</Toast>}
      {sp.retried && <Toast>{Number(sp.retried) ? `${sp.retried} posts are back in the triage queue.` : 'No failed posts to retry.'}</Toast>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <SectionPanel icon={Play} title="New run" text="Start with a dry run: it asks every source but stores nothing, and shows how many posts are new. Google News and GDELT are read week by week; the others reach back as far as they allow.">
          <form action={startBootstrap} className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <label className="text-sm">From<input className="input mt-1 h-9" type="date" name="since" required defaultValue={day(new Date(now.getTime() - 30 * 86_400_000))} /></label>
              <label className="text-sm">To<input className="input mt-1 h-9" type="date" name="until" required defaultValue={day(now)} max={day(now)} /></label>
            </div>
            <fieldset>
              <legend className="label mb-2">Sources ({sources.length})</legend>
              <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {sources.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="sourceId" value={s.id} defaultChecked />
                    <span className="truncate">{s.name}</span><span className="muted text-xs">{s.kind}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="dryRun" defaultChecked />Dry run: count only, store nothing</label>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'A run is in progress' : 'Start'}</button>
          </form>
        </SectionPanel>

        <SectionPanel icon={RotateCcw} title="Failed triage" text="Posts whose triage failed three times, for example while the model was unreachable. Retrying puts them back in the queue.">
          <p className="mb-3 text-2xl font-semibold tabular-nums">{failed}</p>
          <form action={retryFailedTriage}><button className="btn" disabled={!failed}>Retry them</button></form>
        </SectionPanel>
      </div>

      <h2 className="mt-8 mb-3 font-semibold">Runs</h2>
      {!runs.length && <p className="muted text-sm">No runs yet.</p>}
      <div className="space-y-3">
        {runs.map((r) => {
          const stats = (r.stats ?? {}) as RunStats;
          const per = Object.entries(stats.sources ?? {});
          const sum = per.reduce((a, [, s]) => ({ fetched: a.fetched + s.fetched, new: a.new + s.new, known: a.known + s.known }), { fetched: 0, new: 0, known: 0 });
          const p = progress.get(r.id);
          return (
            <div key={r.id} className="panel p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge cls={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
                {r.dryRun && <Badge cls="bg-zinc-500/15">dry run</Badge>}
                <span className="font-medium">{day(r.since)} to {day(r.until)}</span>
                <span className="muted text-xs">· {r.sourceIds.length} sources · started <Ago date={r.createdAt} /> by {r.createdBy?.name || r.createdBy?.email || 'someone'}{r.finishedAt ? ` · finished ${timeAgo(r.finishedAt)}` : ''}</span>
                {ACTIVE.includes(r.status) && (
                  <form action={cancelBootstrap} className="ml-auto"><input type="hidden" name="id" value={r.id} /><button className="btn btn-ghost h-8"><Square className="h-3.5 w-3.5" />Cancel</button></form>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
                <span><b className="tabular-nums">{sum.new}</b> {r.dryRun ? 'new posts in the window' : 'posts stored'}</span>
                <span className="muted">{sum.known} already known · {sum.fetched} fetched</span>
                {p && <span>Triage: <b className="tabular-nums">{p.total - (p.status.NEW ?? 0)}</b> of {p.total}{p.status.FAILED ? `, ${p.status.FAILED} failed` : ''}</span>}
                {p && p.relevant > 0 && (
                  <span className="flex flex-wrap items-center gap-1">{p.relevant} relevant:
                    {(['REBUT', 'FLAG', 'AMPLIFY'] as Action[]).filter((a) => p.action[a]).map((a) => <Badge key={a} cls={ACTION_META[a].cls}>{p.action[a]} {ACTION_META[a].label.toLowerCase()}</Badge>)}
                  </span>
                )}
                {!!stats.digests?.length && <span>{stats.digests.length} archive digests <Link className="underline" href="/briefs">in Briefs</Link></span>}
                {stats.clusters !== undefined && <span className="muted">{stats.clusters} coordination clusters</span>}
              </div>
              {r.error && <p className="mt-2 text-xs text-destructive">{r.error}</p>}
              {per.length > 0 && (
                <details className="mt-3">
                  <summary className="disclosure text-xs">By source</summary>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="label text-left"><tr className="border-b border-[var(--border)]"><th className="py-1.5 pr-3">Source</th><th className="py-1.5 pr-3 text-right">Calls</th><th className="py-1.5 pr-3 text-right">Fetched</th><th className="py-1.5 pr-3 text-right">New</th><th className="py-1.5 pr-3 text-right">Known</th><th className="py-1.5">Problem</th></tr></thead>
                      <tbody>
                        {per.map(([id, s]) => (
                          <tr key={id} className="border-b border-[var(--border)] last:border-0">
                            <td className="py-1.5 pr-3">{s.name} <span className="muted">{s.kind}</span></td>
                            <td className="py-1.5 pr-3 text-right tabular-nums">{s.calls}</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums">{s.fetched}</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums">{s.new}</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums">{s.known}</td>
                            <td className="muted max-w-72 truncate py-1.5" title={s.error}>{s.error ?? ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
