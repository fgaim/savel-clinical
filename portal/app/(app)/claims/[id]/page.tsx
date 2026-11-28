import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { updateClaim } from '@/app/actions';
import { ItemRow } from '@/components/item-row';
import { DraftCard } from '@/components/draft-card';
import { Badge, PageHeader, Stat, VeracityBadge, Pagination, pageParam, urlWith, crumbText } from '@/components/ui';
import { When } from '@/components/when';

export default async function ClaimPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const [{ id }, user, sp] = await Promise.all([params, requireAuth(), searchParams]);
  const page = pageParam(sp.page);
  const c = await prisma.claim.findUnique({ where: { id } });
  if (!c) notFound();
  const occ = await prisma.claimOccurrence.findMany({
    where: { claimId: id },
    include: { item: { include: { source: { select: { name: true } }, entity: { select: { id: true, displayName: true } } } } },
    orderBy: { item: { occurredAt: 'desc' } },
    take: 1000,
  });
  const rebuttals = await prisma.draft.findMany({ where: { itemId: { in: occ.map((o) => o.itemId) }, status: { in: ['APPROVED', 'USED'] } }, orderBy: { updatedAt: 'desc' }, take: 5 });

  // Reach timeline: occurrences per day over the last 30 days.
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10));
  const perDay = new Map<string, number>();
  for (const o of occ) {
    const d = o.item.occurredAt.toISOString().slice(0, 10);
    perDay.set(d, (perDay.get(d) ?? 0) + 1);
  }
  const max = Math.max(1, ...days.map((d) => perDay.get(d) ?? 0));

  return (
    <>
      <PageHeader crumbs={[{ label: 'Claims', href: '/claims' }, { label: crumbText(c.canonicalText) }]} title={c.canonicalText} subtitle={c.storyKey ? `story: ${c.storyKey}` : undefined}>
        <VeracityBadge v={c.veracity} />
        {c.veracitySetById && <Badge cls="bg-violet-500/15">editor verdict</Badge>}
        <Badge cls="bg-zinc-500/15">{c.status.toLowerCase()}</Badge>
      </PageHeader>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Items" value={c.occurrenceCount} />
        <Stat label="Independent sources" value={c.sourceCount} />
        <Stat label="First seen" value={<When date={c.firstSeen} />} />
        <Stat label="Last seen" value={<When date={c.lastSeen} />} />
      </div>
      <section className="panel mt-4 p-4">
        <div className="label mb-2">Reach · last 30 days</div>
        <div className="flex h-20 items-end gap-0.5" role="img" aria-label="Occurrences per day over the last 30 days">
          {days.map((d) => {
            const n = perDay.get(d) ?? 0;
            return <div key={d} title={`${d}: ${n}`} className="flex-1 rounded-sm bg-[var(--color-brand)]" style={{ height: `${n ? Math.max(6, (n / max) * 100) : 2}%`, opacity: n ? 1 : 0.2 }} />;
          })}
        </div>
      </section>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className="space-y-4 lg:col-span-2">
          {rebuttals.length > 0 && (
            <div>
              <h2 className="mb-2 font-semibold">Approved rebuttals to reuse</h2>
              <div className="space-y-3">{rebuttals.map((d) => <DraftCard key={d.id} d={d} />)}</div>
            </div>
          )}
          <h2 className="font-semibold">Occurrences</h2>
          <ul className="space-y-3">{occ.slice((page - 1) * 15, page * 15).map((o) => <ItemRow key={o.itemId} it={o.item} />)}</ul>
          <Pagination page={page} pageSize={15} total={occ.length} href={(p) => urlWith(`/claims/${id}`, { page: p })} />
        </section>
        {hasRole(user.role, 'EDITOR') && (
          <form action={updateClaim} className="panel h-fit space-y-2 p-4">
            <h2 className="font-semibold">Verdict</h2>
            <input type="hidden" name="id" value={c.id} />
            <textarea className="input" name="canonicalText" rows={3} defaultValue={c.canonicalText} />
            <select className="input" name="veracity" defaultValue={c.veracitySetById ? c.veracity ?? '' : ''}>
              <option value="">Inherit from occurrences</option>
              {['REFUTED', 'MISLEADING', 'SUPPORTED', 'UNVERIFIED', 'NOT_A_CLAIM'].map((v) => <option key={v} value={v}>{v.toLowerCase().replace('_', ' ')}</option>)}
            </select>
            <select className="input" name="status" defaultValue={c.status}>
              {['OPEN', 'REBUTTED', 'MONITORING', 'DISMISSED'].map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
            </select>
            <textarea className="input" name="note" rows={2} placeholder="Note" defaultValue={c.note ?? ''} />
            <button className="btn btn-primary">Save</button>
            <p className="muted text-xs">Find evidence: <Link className="underline" href={`/knowledge?q=${encodeURIComponent(c.canonicalText)}`}>search the knowledge base</Link></p>
          </form>
        )}
      </div>
    </>
  );
}
