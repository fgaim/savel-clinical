import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { createWatchTopic, toggleWatchTopic } from '@/app/actions';
import { Badge, PageHeader, Empty, Pagination, pageParam, urlWith, ListSearch } from '@/components/ui';

const PAGE_SIZE = 25;

export default async function Watch({ searchParams }: { searchParams: Promise<{ error?: string; q?: string; page?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const page = pageParam(sp.page);
  const q = sp.q?.trim();
  const where = q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { terms: { has: q } }] } : {};
  const [topics, total] = await Promise.all([
    prisma.watchTopic.findMany({ where, include: { user: { select: { name: true, email: true } }, _count: { select: { items: true } } }, orderBy: [{ active: 'desc' }, { createdAt: 'desc' }], take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE }),
    prisma.watchTopic.count({ where }),
  ]);
  return (
    <>
      <PageHeader title="Topics to Watch" subtitle="Subjects the team follows closely. Posts about them rank higher, and “must” subjects always appear in the daily brief." />
      <form action={createWatchTopic} className="panel mb-6 grid gap-2 p-4 md:grid-cols-6">
        <input className="input md:col-span-2" name="name" placeholder="Topic name, e.g. Assab claims" required />
        <input className="input md:col-span-2" name="terms" placeholder="Terms, comma-separated: Assab, ዓሰብ, አሰብ, عصب" required />
        <select className="input" name="tag" defaultValue="CONSIDER"><option value="CONSIDER">consider</option><option value="MUST">must cover</option></select>
        <button className="btn btn-primary">Add topic</button>
        {sp.error && <p className="text-xs text-red-600 md:col-span-6">Name and at least one term are required.</p>}
      </form>
      <div className="mb-3 flex justify-end"><ListSearch action="/watch" q={q} placeholder="Search topics" /></div>
      {!topics.length && <Empty>{q ? 'No topics match.' : 'No watch topics yet.'}</Empty>}
      <ul className="space-y-2">
        {topics.map((t) => (
          <li key={t.id} className={`panel flex flex-wrap items-center gap-3 p-3 ${t.active ? '' : 'opacity-50'}`}>
            <div className="min-w-0 flex-1">
              <div className="font-medium">{t.name}</div>
              <div className="muted text-xs">{t.terms.join(', ')} · by {t.user.name ?? t.user.email}</div>
            </div>
            <Badge cls={t.tag === 'MUST' ? 'bg-red-500/15' : 'bg-zinc-500/15'}>{t.tag.toLowerCase()}</Badge>
            <span className="muted text-xs tabular-nums">{t._count.items} items</span>
            {(t.userId === user.id || user.role === 'ADMIN') && (
              <form action={toggleWatchTopic} className="flex gap-1">
                <input type="hidden" name="id" value={t.id} />
                <button className="btn">{t.active ? 'Pause' : 'Resume'}</button>
                <button className="btn" name="delete" value="1">Delete</button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <Pagination page={page} pageSize={PAGE_SIZE} total={total} href={(p) => urlWith('/watch', { q, page: p })} />
    </>
  );
}
