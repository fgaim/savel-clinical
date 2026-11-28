import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { runAllSources } from '@/app/actions';
import { sourceWhere } from '@/lib/sources';
import { Toast } from '@/components/toast';
import { SourcesTable, type SourceRow } from '@/components/tables/admin-tables';
import { tableParams, tableView } from '@/lib/table';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { PageHeader, timeAgo, urlWith, ListSearch } from '@/components/ui';
import type { Prisma } from '@/generated/prisma/client';

export default async function Sources({ searchParams }: { searchParams: Promise<{ q?: string; show?: string; page?: string; size?: string; sort?: string; dir?: string; bulk?: string; n?: string }> }) {
  const [user, sp] = await Promise.all([requireAuth(), searchParams]);
  const q = sp.q?.trim();
  const where: Prisma.SourceWhereInput = sourceWhere(sp);
  const admin = hasRole(user.role, 'ADMIN');
  // Server-side sorting and paging; enabled first, by category and name, by default.
  const t = tableParams(sp, ['name', 'kind', 'tier', 'every', 'run', 'count', 'items', 'health']);
  const d = t.dir;
  const SORT: Record<string, Prisma.SourceOrderByWithRelationInput[]> = {
    name: [{ name: d }], kind: [{ kind: d }, { name: 'asc' }], tier: [{ tier: d }, { name: 'asc' }], every: [{ intervalMinutes: d }],
    run: [{ lastRunAt: { sort: d, nulls: 'last' } }], count: [{ lastCount: d }], items: [{ items: { _count: d } }], health: [{ consecutiveFailures: d }, { name: 'asc' }],
  };
  const orderBy = (t.sort && SORT[t.sort.id]) || [{ enabled: 'desc' }, { category: 'asc' }, { name: 'asc' }];
  const [sources, total, view] = await Promise.all([
    prisma.source.findMany({ where, orderBy, include: { _count: { select: { items: true } } }, take: t.size, skip: t.skip }),
    prisma.source.count({ where }),
    tableView('sources'),
  ]);
  const rows: SourceRow[] = sources.map((s) => ({
    id: s.id, name: s.name, category: s.category, kind: s.kind, tier: s.tier, every: s.intervalMinutes >= 60 ? `${Math.round(s.intervalMinutes / 60)}h` : `${s.intervalMinutes}m`,
    lastRun: timeAgo(s.lastRunAt), lastCount: s.lastCount, items: s._count.items, enabled: s.enabled,
    health: !s.lastRunAt ? { label: 'not run', cls: 'bg-zinc-500/15' } : s.consecutiveFailures ? { label: `${s.consecutiveFailures} failing`, cls: 'bg-red-500/15 text-red-700 dark:text-red-300', title: s.lastError ?? undefined } : { label: 'ok', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  }));
  return (
    <>
      <PageHeader title="Sources" subtitle="Where erena collects from: news feeds, search, public social channels, Wikipedia and scholarship. Open a source to see its posts or change its settings.">
        {admin && <form action={runAllSources}><button className="btn">Run all now</button></form>}
        {admin && <Link href="/admin/sources/new" className="btn btn-primary"><Plus className="h-4 w-4" />Add source</Link>}
      </PageHeader>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          {[['', 'All'], ['on', 'On'], ['failing', 'Failing'], ['off', 'Off']].map(([v, label]) => (
            <Link key={v} href={urlWith('/admin/sources', { q, show: v || undefined })} className={`rounded-lg px-3 py-1.5 text-sm ${(sp.show ?? '') === v ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{label}</Link>
          ))}
        </div>
      </div>
      {sp.bulk && <Toast>{`${sp.n} source${sp.n === '1' ? '' : 's'} ${({ run: 'queued to run', enable: 'turned on', disable: 'turned off' } as Record<string, string>)[sp.bulk] ?? 'updated'}.`}</Toast>}
      <SourcesTable rows={rows} total={total} page={t.page} pageSize={t.size} sort={t.sort} view={view} admin={admin} filters={{ q, show: sp.show }} back={urlWith('/admin/sources', { q, show: sp.show, sort: sp.sort, dir: sp.dir, size: sp.size })}
        toolbar={<ListSearch action="/admin/sources" q={q} placeholder="Search sources" keep={{ show: sp.show }} />} />
    </>
  );
}
