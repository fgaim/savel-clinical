import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { retrieve, passageUrl } from '@/lib/retrieval';
import { addKnowledge } from '@/app/actions';
import { Badge, PageHeader, Pagination, pageParam, urlWith } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import type { Prisma } from '@/generated/prisma/client';
import { AutoForm } from '@/components/auto-form';
import { KnowledgeTable } from '@/components/tables/admin-tables';
import { tableParams, tableView } from '@/lib/table';
import { SearchInput } from '@/components/search-input';

const PAGE_SIZE = 25;

const KIND_CLS: Record<string, string> = { PRIMARY: 'bg-emerald-500/15', RECORD: 'bg-sky-500/15', SECONDARY: 'bg-zinc-500/15', REFERENCE: 'bg-amber-500/15', VERDICT: 'bg-violet-500/15' };

export default async function Knowledge({ searchParams }: { searchParams: Promise<{ q?: string; error?: string; msg?: string; page?: string; size?: string; kind?: string; sort?: string; dir?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const t = tableParams(sp, ['title', 'kind', 'tier', 'passages', 'status']);
  const q = sp.q?.trim();
  const KINDS = ['PRIMARY', 'RECORD', 'SECONDARY', 'REFERENCE', 'VERDICT'] as const;
  const kind = KINDS.find((k) => k === sp.kind);
  // The search finds passages (below) and filters the document list by title or citation.
  const docWhere: Prisma.KbDocumentWhereInput = { ...(kind ? { kind } : {}), ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { citation: { contains: q, mode: 'insensitive' } }] } : {}) };
  const [docs, total, results, view] = await Promise.all([
    prisma.kbDocument.findMany({ where: docWhere, orderBy: t.sort?.id === 'title' ? [{ title: t.dir }] : t.sort?.id === 'kind' ? [{ kind: t.dir }, { title: 'asc' }] : t.sort?.id === 'tier' ? [{ reliabilityTier: t.dir }, { title: 'asc' }] : t.sort?.id === 'passages' ? [{ chunks: { _count: t.dir } }] : t.sort?.id === 'status' ? [{ status: t.dir }, { title: 'asc' }] : [{ reliabilityTier: 'asc' }, { kind: 'asc' }, { title: 'asc' }, { id: 'asc' }], include: { _count: { select: { chunks: true } } }, take: t.size, skip: t.skip }),
    prisma.kbDocument.count({ where: docWhere }),
    sp.q ? retrieve(sp.q, 8) : Promise.resolve([]),
    tableView('knowledge'),
  ]);
  return (
    <>
      <PageHeader title="Knowledge base" subtitle="The evidence drafts and verdicts cite: treaties, UN resolutions, arbitration decisions, the curated record and references." />
      <AutoForm className="mb-4 flex gap-2" action="/knowledge">
        {kind && <input type="hidden" name="kind" value={kind} />}
        <SearchInput className="input" type="search" name="q" value={sp.q} placeholder="Search the evidence, e.g. “Assab belongs to Ethiopia”" />
      </AutoForm>
      {sp.q && (
        <section className="mb-8 space-y-2">
          <h2 className="font-semibold">{results.length} passages</h2>
          {results.map((r) => (
            <div key={r.chunkId} className="panel p-3 text-sm">
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                <Badge cls={KIND_CLS[r.kind]}>{r.kind.toLowerCase()}</Badge>
                <Link className="font-medium hover:underline" href={`/knowledge/${r.documentId}`}>{r.title}</Link>
                {r.page && <span className="muted">p. {r.page}</span>}
                {passageUrl(r) && <a className="muted underline" href={passageUrl(r)!} target="_blank" rel="noopener noreferrer">source ↗</a>}
                <span className="muted ml-auto tabular-nums">{r.rank.toFixed(3)}</span>
              </div>
              <p className="leading-relaxed">{r.text.slice(0, 700)}{r.text.length > 700 ? '…' : ''}</p>
            </div>
          ))}
        </section>
      )}

      <div className="mb-3 flex flex-wrap gap-1">
        {[['', 'All'], ...KINDS.map((k) => [k, k.toLowerCase()])].map(([k, label]) => (
          <Link key={k} href={urlWith('/knowledge', { q, kind: k || undefined })} className={`rounded-lg px-3 py-1.5 text-sm capitalize ${(kind ?? '') === k ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{label}</Link>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2">
          <KnowledgeTable total={total} page={t.page} pageSize={t.size} sort={t.sort} view={view}
            rows={docs.map((d) => ({ id: d.id, title: d.title, citation: d.citation, kind: d.kind.toLowerCase(), kindCls: KIND_CLS[d.kind], tier: d.reliabilityTier, passages: d._count.chunks, status: d.status.toLowerCase(), error: d.error }))} />
        </section>
        {hasRole(user.role, 'EDITOR') && (
          <form action={addKnowledge} className="panel space-y-2 p-4">
            <h2 className="font-semibold">Add evidence</h2>
            {sp.error && <p className="text-xs text-red-600">{sp.error === 'pdf' ? `PDF: ${sp.msg}` : sp.error === 'content' ? 'Give a URL, a PDF or text.' : 'Title (3+ chars), kind and tier are required.'}</p>}
            <input className="input" name="title" required placeholder="Title" />
            <input className="input" name="citation" placeholder="Formal citation (optional)" />
            <div className="flex gap-2">
              <select className="input" name="kind" defaultValue="SECONDARY">{['PRIMARY', 'RECORD', 'SECONDARY', 'REFERENCE'].map((k) => <option key={k} value={k}>{k.toLowerCase()}</option>)}</select>
              <select className="input" name="tier" defaultValue="2"><option value="1">tier 1</option><option value="2">tier 2</option><option value="3">tier 3</option></select>
            </div>
            <input className="input" name="rationale" placeholder="Why this tier (optional)" />
            <input className="input" name="url" type="url" placeholder="URL (web page or PDF)" />
            <input className="input" name="file" type="file" accept="application/pdf" />
            <textarea className="input" name="text" rows={4} placeholder="…or paste text" />
            <SubmitButton className="btn btn-primary" pendingText="Extracting & indexing…">Add</SubmitButton>
          </form>
        )}
      </div>
    </>
  );
}
