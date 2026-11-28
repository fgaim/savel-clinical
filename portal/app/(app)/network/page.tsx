import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import type { NetworkRun } from '@/generated/prisma/client';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { reviewCluster, reviewFlag, runNetworkAnalysis } from '@/app/actions';
import { FLAG_RULES, DUP_SIMILARITY, DUP_WINDOW_H, CLAIM_WINDOW_H, MIN_SHARED_CLAIMS, MIN_CLUSTER } from '@/lib/pipeline/network';
import { buildKnowledgeGraph } from '@/lib/graph';
import { KnowledgeGraph } from '@/components/graph/knowledge-graph';
import { ActorHeatmap } from '@/components/graph/actor-heatmap';
import { actorNarrativeHeatmap, HEATMAP_DAYS, type HeatmapDays } from '@/lib/actor-heatmap';
import { Toast } from '@/components/toast';
import { Badge, PageHeader, Empty, Pagination, pageParam, urlWith } from '@/components/ui';
import { Ago } from '@/components/when';
import { When } from '@/components/when';

type Member = { platform: string; handle: string };

const CLUSTERS = 20;
const FLAGS = 25;

export default async function Network({ searchParams }: { searchParams: Promise<{ queued?: string; cpage?: string; fpage?: string; cluster?: string; hm?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const [cpage, fpage] = [pageParam(sp.cpage), pageParam(sp.fpage)];
  const cWhere = { status: { not: 'DISMISSED' as const } };
  const fWhere = { status: { in: ['PROPOSED' as const, 'ACTIVE' as const, 'EXPIRED' as const] } };
  const hmDays = (HEATMAP_DAYS as readonly number[]).includes(Number(sp.hm)) ? (Number(sp.hm) as HeatmapDays) : 30;
  const [graph, heatmap, clusters, flags, cTotal, fTotal, lastRun] = await Promise.all([
    buildKnowledgeGraph({ days: 30, mode: 'all' }),
    actorNarrativeHeatmap(hmDays),
    prisma.coordinationCluster.findMany({ where: cWhere, orderBy: [{ status: 'asc' }, { score: 'desc' }], take: CLUSTERS, skip: (cpage - 1) * CLUSTERS }),
    prisma.accountFlag.findMany({ where: fWhere, orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }], take: FLAGS, skip: (fpage - 1) * FLAGS }),
    prisma.coordinationCluster.count({ where: cWhere }),
    prisma.accountFlag.count({ where: fWhere }),
    prisma.networkRun.findFirst({ orderBy: { createdAt: 'desc' }, include: { startedBy: { select: { name: true, email: true } } } }),
  ]);
  const canReview = hasRole(user.role, 'EDITOR');
  return (
    <>
      <PageHeader title="Network & Knowledge Graph" subtitle="Actors, narratives and claims, and the public accounts that post the same thing at the same time. Judged on behavior only, as shown on the platform; nothing here is confirmed until an editor checks it.">
        {canReview && <form action={runNetworkAnalysis}><button className="btn btn-primary">Run analysis</button></form>}
      </PageHeader>
      {sp.queued && <Toast variant="info">Network analysis queued. Its result appears under the title when it finishes; refresh to see it.</Toast>}
      <LastRun run={lastRun} />

      <section id="graph" className="mb-8 scroll-mt-16">
        <KnowledgeGraph initialData={graph} defaultView="3d" highlightClusterId={sp.cluster ?? null} />
      </section>

      <ActorHeatmap map={heatmap} hrefFor={(d) => urlWith('/network', { ...sp, hm: d === 30 ? undefined : String(d) }) + '#heatmap'} />

      <div className="panel mb-6 p-4 text-sm">
        <div className="label mb-1">Documented criteria</div>
        <ul className="muted list-disc space-y-0.5 pl-5">
          <li>Coordination: distinct accounts posting near-duplicate text (similarity ≥ {DUP_SIMILARITY}) within {DUP_WINDOW_H} h, or pushing the same {MIN_SHARED_CLAIMS}+ claims within {CLAIM_WINDOW_H} h; clusters of {MIN_CLUSTER}+ accounts.</li>
          {FLAG_RULES.map((r) => <li key={r.criterion}>Account flag <code>{r.criterion}</code>: {r.min}+ items routed to {r.action.toLowerCase()} in {r.days} days. Two editors to activate; expires after 90 days unless renewed.</li>)}
          <li>Never based on nationality or ethnicity. Uses: platform reports and published network research only.</li>
        </ul>
      </div>

      <h2 className="mb-3 font-semibold">Coordination clusters</h2>
      {!clusters.length ? <Empty>No coordinated clusters detected in the last 14 days.</Empty> : (
        <ul className="mb-8 space-y-3">
          {clusters.map((c) => (
            <li key={c.id} className="panel p-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge cls={c.status === 'CONFIRMED' ? 'bg-red-500/15' : 'bg-amber-500/15'}>{c.status.toLowerCase()}</Badge>
                <span className="font-medium">{c.memberCount} accounts</span>
                <span className="muted">· {c.method.replace('_', ' ')} · {c.itemIds.length} items · score {c.score} · <Ago date={c.lastSeen} /></span>
                <div className="ml-auto flex items-center gap-1.5">
                  <Link className="btn h-8 text-xs" href={sp.cluster === c.id ? '/network#graph' : `/network?cluster=${c.id}#graph`}>
                    {sp.cluster === c.id ? 'Clear highlight' : 'Highlight in graph'}
                  </Link>
                  <a className="btn h-8 text-xs" href={`/api/network/${c.id}/report`}>Network report ↓</a>
                </div>
              </div>
              <p className="mt-2 text-xs">{(c.members as Member[]).map((m) => `${m.platform}:${m.handle}`).join(' · ')}</p>
              {canReview && (
                <form action={reviewCluster} className="mt-2 flex flex-wrap gap-2">
                  <input type="hidden" name="id" value={c.id} />
                  <input className="input max-w-sm flex-1" name="note" placeholder="Review note" defaultValue={c.note ?? ''} />
                  <button className="btn btn-primary" name="status" value="CONFIRMED">Confirm</button>
                  <button className="btn" name="status" value="DISMISSED" title="Reviewed: these accounts are not acting in concert">Not coordinated</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mb-8"><Pagination page={cpage} pageSize={CLUSTERS} total={cTotal} href={(p) => urlWith('/network', { cpage: p, fpage: sp.fpage })} /></div>

      <h2 id="flags" className="mb-3 scroll-mt-20 font-semibold">Account flags</h2>
      {!flags.length ? <Empty>No accounts meet a flag threshold.</Empty> : (
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="label text-left"><tr className="border-b border-[var(--border)]"><th className="p-3">Account</th><th className="p-3">Criterion</th><th className="p-3 text-right">Evidence</th><th className="p-3">Status</th><th className="p-3">Review by</th><th className="p-3" /></tr></thead>
            <tbody>
              {flags.map((f) => (
                <tr key={f.id} className="border-b border-[var(--border)] align-top last:border-0">
                  <td className="p-3"><span className="font-medium">{f.platform}:{f.handle}</span>{f.entityId && <> · <Link className="underline" href={`/entities/${f.entityId}`}>entity</Link></>}</td>
                  <td className="p-3"><code>{f.criterion}</code></td>
                  <td className="p-3 text-right"><Link className="underline" href={`/feed?q=${encodeURIComponent(f.handle)}`}>{f.evidenceIds.length} items</Link></td>
                  <td className="p-3"><Badge cls={f.status === 'ACTIVE' ? 'bg-red-500/15' : f.status === 'EXPIRED' ? 'bg-zinc-500/15' : 'bg-amber-500/15'}>{f.status.toLowerCase()}</Badge><div className="muted text-xs">{f.approvals.length}/2 approvals</div></td>
                  <td className="p-3 text-xs"><When date={f.reviewBy} /></td>
                  <td className="p-3">
                    {canReview && (
                      <form action={reviewFlag} className="flex flex-wrap gap-1">
                        <input type="hidden" name="id" value={f.id} />
                        {f.status === 'PROPOSED' && !f.approvals.includes(user.id) && <button className="btn btn-primary" name="decision" value="approve">Approve</button>}
                        {f.status === 'EXPIRED' && <button className="btn" name="decision" value="renew">Renew</button>}
                        <button className="btn" name="decision" value="clear">Clear</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={fpage} pageSize={FLAGS} total={fTotal} href={(p) => `${urlWith('/network', { cpage: sp.cpage, fpage: p })}#flags`} />
    </>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** When network analysis last ran, by whom, and what it found: also when it found nothing. */
function LastRun({ run }: { run: (NetworkRun & { startedBy: { name: string | null; email: string } | null }) | null }) {
  if (!run) return <p className="muted mb-4 text-xs">Network analysis has not run yet.</p>;
  const who = run.startedBy ? `started by ${run.startedBy.name ?? run.startedBy.email}` : 'scheduled';
  const days = Math.round(((run.finishedAt ?? run.createdAt).getTime() - run.since.getTime()) / 86_400_000);
  if (run.status === 'RUNNING') return <p className="muted mb-4 text-xs">Network analysis is running ({who}, <Ago date={run.createdAt} />).</p>;
  if (run.status === 'FAILED') return <p className="mb-4 text-xs text-destructive">The last network analysis failed (<Ago date={run.createdAt} />, {who}): {run.error}</p>;
  return (
    <p className="muted mb-4 text-xs">
      Last run <Ago date={run.finishedAt ?? run.createdAt} /> ({who}): compared {plural(run.posts, 'post')} to rebut or flag from the last {days} days and found{' '}
      {run.clusters || run.pairs ? <>{plural(run.pairs, 'matching pair')}, {plural(run.clusters, 'cluster')} and {plural(run.flags, 'new flag')}</> : 'no coordinated posting'}.
      {run.noHandle > 0 && <> {plural(run.noHandle, 'social post')} could not be compared: no author handle was collected for them.</>}
    </p>
  );
}
