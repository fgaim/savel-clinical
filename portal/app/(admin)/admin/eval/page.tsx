import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { runEvaluation } from '@/app/actions';
import { Markdown } from '@/components/markdown';
import { Toast } from '@/components/toast';
import { Badge, PageHeader, Empty, Pagination, pageParam, urlWith } from '@/components/ui';
import { Ago } from '@/components/when';

export default async function Eval({ searchParams }: { searchParams: Promise<{ queued?: string; run?: string; page?: string }> }) {
  await requireAuth('ADMIN');
  const sp = await searchParams;
  const page = pageParam(sp.page);
  const [runs, total] = await Promise.all([prisma.evalRun.findMany({ orderBy: { createdAt: 'desc' }, take: 20, skip: (page - 1) * 20 }), prisma.evalRun.count()]);
  const current = runs.find((r) => r.id === sp.run) ?? runs[0];
  return (
    <>
      <PageHeader title="Evaluation" subtitle="Triage against the gold set (config/eval-gold.jsonl) plus every editor decision. Run after any prompt or model change.">
        <form action={runEvaluation}><button className="btn btn-primary">Run evaluation</button></form>
      </PageHeader>
      {sp.queued && <Toast variant="info">Evaluation started. It takes a minute or two; refresh to see the result.</Toast>}
      {!runs.length ? <Empty>No evaluation runs yet.</Empty> : (
        <div className="grid gap-6 lg:grid-cols-4">
          <ul className="space-y-2 lg:col-span-1">
            {runs.map((r) => (
              <li key={r.id}>
                <a href={`/admin/eval?run=${r.id}`} className={`panel block p-3 text-sm ${r.id === current?.id ? 'ring-2 ring-[var(--color-brand)]' : ''}`}>
                  <div className="flex items-center justify-between"><span className="tabular-nums">{Math.round((r.correct / Math.max(1, r.total)) * 100)}%</span><Badge cls={r.gatesPassed ? 'bg-emerald-500/15' : 'bg-red-500/15'}>{r.gatesPassed ? 'gates pass' : 'gates fail'}</Badge></div>
                  <div className="muted text-xs">{r.total} cases · <Ago date={r.createdAt} /></div>
                </a>
              </li>
            ))}
            <li><Pagination page={page} pageSize={20} total={total} href={(p) => urlWith('/admin/eval', { page: p })} /></li>
          </ul>
          {current && <article className="panel overflow-x-auto p-5 lg:col-span-3"><Markdown>{current.report}</Markdown></article>}
        </div>
      )}
    </>
  );
}
