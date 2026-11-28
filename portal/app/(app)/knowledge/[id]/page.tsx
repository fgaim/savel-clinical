import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { reingestKnowledge } from '@/app/actions';
import { Badge, PageHeader, crumbText } from '@/components/ui';
import { Ago } from '@/components/when';

export default async function KnowledgeDoc({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireAuth('NURSE')]);
  const d = await prisma.kbDocument.findUnique({ where: { id }, include: { chunks: { orderBy: { ordinal: 'asc' }, take: 400 }, _count: { select: { chunks: true } } } });
  if (!d) notFound();
  return (
    <>
      <PageHeader crumbs={[{ label: 'Knowledge base', href: '/knowledge' }, { label: crumbText(d.title) }]} title={d.title} subtitle={d.citation ?? undefined}>
        <Badge cls="bg-zinc-500/15">{d.kind.toLowerCase().replace('_', ' ')} · tier {d.reliabilityTier}</Badge>
        {d.citeKey && <Badge cls="bg-primary/10 text-primary">{d.citeKey}</Badge>}
        {d.url && <a className="btn" href={d.url} target="_blank" rel="noopener noreferrer">Source ↗</a>}
        {hasRole(user.role, 'CLINICIAN') && <form action={reingestKnowledge}><input type="hidden" name="id" value={d.id} /><button className="btn">Re-ingest</button></form>}
      </PageHeader>
      <div className="panel mb-4 p-4 text-sm">
        <p>Status: <span className="font-medium">{d.status.toLowerCase()}</span>{d.error && <span className="text-red-600"> · {d.error}</span>} · {d._count.chunks} passages{d.pageCount ? ` · ${d.pageCount} pages` : ''} · updated <Ago date={d.updatedAt} /></p>
        {d.license && <p className="muted mt-1">Licence: {d.license}</p>}
        {d.tierRationale && <p className="muted mt-1">Tier rationale: {d.tierRationale}</p>}
      </div>
      <ol className="space-y-2">
        {d.chunks.map((c) => (
          <li key={c.id} id={`p-${c.id}`} className="panel scroll-mt-20 p-3 text-sm target:ring-2 target:ring-primary"><div className="muted mb-1 text-xs">#{c.ordinal + 1}{c.section ? ` · ${c.section}` : ''}{c.page ? ` · p. ${c.page}` : ''}</div>{c.text}</li>
        ))}
      </ol>
      {d._count.chunks > 400 && <p className="muted mt-3 text-sm">Showing the first 400 of {d._count.chunks} passages. Use search to find the rest.</p>}
    </>
  );
}
