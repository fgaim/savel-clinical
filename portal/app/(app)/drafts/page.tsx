import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { DraftCard } from '@/components/draft-card';
import { Toast } from '@/components/toast';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { PageHeader, Empty, Pagination, pageParam, urlWith, ListSearch } from '@/components/ui';
import type { DraftStatus, Prisma } from '@/generated/prisma/client';

const TABS: { status: DraftStatus; label: string }[] = [
  { status: 'DRAFT', label: 'To check' },
  { status: 'APPROVED', label: 'Approved · ready to post' },
  { status: 'USED', label: 'Posted' },
  { status: 'DISCARDED', label: 'Discarded' },
];

export default async function Drafts({ searchParams }: { searchParams: Promise<{ status?: string; page?: string; q?: string; drafting?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const page = pageParam(sp.page);
  const status = (TABS.find((t) => t.status === sp.status)?.status ?? 'DRAFT') as DraftStatus;
  const term = sp.q?.trim();
  const here = urlWith('/drafts', { status: sp.status, q: term, page: sp.page });
  const where: Prisma.DraftWhereInput = { status, ...(term ? { OR: [{ body: { contains: term, mode: 'insensitive' } }, { item: { title: { contains: term, mode: 'insensitive' } } }] } : {}) };
  const [drafts, counts, total] = await Promise.all([
    prisma.draft.findMany({ where, include: { item: { select: { id: true, title: true, platform: true, url: true } } }, orderBy: { updatedAt: 'desc' }, take: 15, skip: (page - 1) * 15 }),
    prisma.draft.groupBy({ by: ['status'], _count: true }),
    prisma.draft.count({ where }),
  ]);
  const n = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  return (
    <>
      <PageHeader title="Drafts" subtitle="Agents write the first draft of every response. Check each against its evidence, edit it and approve it. Approved drafts are ready for any member to copy and post on the platform where it is needed." />
      {sp.drafting && <Toast variant="info">Redraft requested. You will be notified when it is ready.</Toast>}
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((t) => <Link key={t.status} href={urlWith('/drafts', { status: t.status, q: term })} className={`btn ${t.status === status ? 'btn-primary' : ''}`}>{t.label} ({n(t.status)})</Link>)}
        <div className="ml-auto"><ListSearch action="/drafts" q={term} placeholder="Search drafts" keep={{ status }} /></div>
      </div>
      {!drafts.length && <Empty>No drafts here.</Empty>}
      <div className="space-y-4">
        {drafts.map((d) => (
          <section key={d.id} className="panel p-4">
            <p className="mb-2 text-sm">For: <Link className="font-medium hover:underline" href={`/items/${d.item.id}`}>{d.item.title || d.item.url}</Link> <span className="muted">· {d.item.platform}</span></p>
            <DraftCard d={d} next={here} editable canApprove={hasRole(user.role, 'EDITOR')} showModel={hasRole(user.role, 'ADMIN')} />
          </section>
        ))}
      </div>
      <Pagination page={page} pageSize={15} total={total} href={(p) => urlWith('/drafts', { status, q: term, page: p })} />
    </>
  );
}
