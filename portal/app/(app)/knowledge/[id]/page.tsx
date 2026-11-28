import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { reingestKnowledge } from '@/app/actions';
import { Badge, PageHeader, crumbText } from '@/components/ui';
import { Ago } from '@/components/when';

export default async function KnowledgeDoc({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireAuth()]);
  const d = await prisma.kbDocument.findUnique({ where: { id }, include: { chunks: { orderBy: { ordinal: 'asc' }, take: 40 }, _count: { select: { chunks: true } } } });
  if (!d) notFound();
  return (
    <>
      <PageHeader crumbs={[{ label: 'Knowledge base', href: '/knowledge' }, { label: crumbText(d.title) }]} title={d.title} subtitle={d.citation ?? undefined}>
        <Badge cls="bg-zinc-500/15">{d.kind.toLowerCase()} · tier {d.reliabilityTier}</Badge>
        {d.url && <a className="btn" href={d.url} target="_blank" rel="noopener noreferrer">Source ↗</a>}
        {hasRole(user.role, 'EDITOR') && <form action={reingestKnowledge}><input type="hidden" name="id" value={d.id} /><button className="btn">Re-ingest</button></form>}
      </PageHeader>
      <div className="panel mb-4 p-4 text-sm">
        <p>Status: <span className="font-medium">{d.status.toLowerCase()}</span>{d.error && <span className="text-red-600"> · {d.error}</span>} · {d._count.chunks} passages{d.pageCount ? ` · ${d.pageCount} pages` : ''} · updated <Ago date={d.updatedAt} /></p>
        {d.tierRationale && <p className="muted mt-1">Tier rationale: {d.tierRationale}</p>}
      </div>
      <ol className="space-y-2">
        {d.chunks.map((c) => (
          <li key={c.id} className="panel p-3 text-sm"><div className="muted mb-1 text-xs">#{c.ordinal + 1}{c.page ? ` · p. ${c.page}` : ''}</div>{c.text}</li>
        ))}
      </ol>
      {d._count.chunks > 40 && <p className="muted mt-3 text-sm">Showing the first 40 of {d._count.chunks} passages. Use search to find the rest.</p>}
    </>
  );
}
