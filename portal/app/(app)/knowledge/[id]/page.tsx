import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ListTree, X } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { reingestKnowledge } from '@/app/actions';
import { Badge, PageHeader, Pagination, crumbText, pageParam, urlWith } from '@/components/ui';
import { Ago } from '@/components/when';
import { AutoForm } from '@/components/auto-form';
import { SearchInput } from '@/components/search-input';
import { PassageAnchor } from '@/components/passage-anchor';

const PAGE = 40;

/** Outline order: Annex I, then numbered sections by number (4.2 before 4.10), then the later annexes and parts, then the rest as they appear. */
function outlineKey(section: string, first: number): number[] {
  const num = section.match(/^(\d{1,2})(?:\.(\d{1,2}))?\.?\s/);
  if (num) return [1, Number(num[1]), Number(num[2] ?? 0), first];
  const part = ['Annex I', 'Annex II', 'Annex III', 'Labelling', 'Package leaflet'].indexOf(section);
  if (part === 0) return [0, 0, 0, first];
  if (part > 0) return [2, part, 0, first];
  return [3, first, 0, 0];
}
const byOutline = (a: { section: string | null; first: number }, b: { section: string | null; first: number }) => {
  const [x, y] = [outlineKey(a.section ?? '', a.first), outlineKey(b.section ?? '', b.first)];
  return x.reduce((d, v, i) => d || v - y[i]!, 0);
};

type Row = { id: string; ordinal: number; section: string | null; page: number | null; text: string };

/** Search terms marked in a passage (case-insensitive, whole words of 2+ letters). */
function marked(text: string, q: string | undefined) {
  const terms = (q ?? '').split(/\s+/).map((t) => t.replace(/[^\p{L}\p{N}-]/gu, '')).filter((t) => t.length > 1);
  if (!terms.length) return text;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[-]/g, '\\-')).join('|')})`, 'giu');
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded bg-amber-300/50 px-0.5 text-foreground dark:bg-amber-400/30">{part}</mark> : part));
}

/**
 * One knowledge-base document: its outline (sections with passage counts), search within it, and
 * its passages a page at a time. Citations link to a passage as `#p-<id>`; `?passage=<id>` opens
 * the page that holds it (PassageAnchor sends older links there), and an ID retired by a re-ingest
 * opens the passage that now holds its text.
 */
export default async function KnowledgeDoc({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; section?: string; page?: string; passage?: string }> }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireAuth('NURSE')]);
  const d = await prisma.kbDocument.findUnique({ where: { id }, include: { _count: { select: { chunks: true } } } });
  if (!d) notFound();
  const q = sp.q?.trim() || undefined;
  const section = sp.section || undefined;

  // A linked passage opens on its own page, unfiltered.
  const target = sp.passage ? await prisma.kbChunk.findFirst({ where: { documentId: id, OR: [{ id: sp.passage }, { aliases: { has: sp.passage } }] }, select: { id: true, ordinal: true } }) : null;
  // A passage from before a re-ingest moved the boundaries: open the passage that now holds its text.
  if (target && target.id !== sp.passage) redirect(`/knowledge/${id}?passage=${target.id}#p-${target.id}`);
  const filtered = !target && (q || section);
  const page = target ? Math.floor(target.ordinal / PAGE) + 1 : pageParam(sp.page);

  const outline = await prisma.$queryRaw<{ section: string | null; n: number; first: number }[]>`
    SELECT section, count(*)::int AS n, min(ordinal)::int AS first FROM "KbChunk" WHERE "documentId" = ${id} GROUP BY section ORDER BY min(ordinal)`;
  // Same text search as retrieval (English stemming, GIN index), plus a plain substring match for codes and doses.
  const [rows, total] = filtered
    ? await Promise.all([
        prisma.$queryRaw<Row[]>`
          SELECT id, ordinal, section, page, text FROM "KbChunk"
          WHERE "documentId" = ${id}
            AND (${section ?? null}::text IS NULL OR section = ${section ?? null})
            AND (${q ?? null}::text IS NULL OR to_tsvector('english', text) @@ websearch_to_tsquery('english', ${q ?? ''}) OR text ILIKE '%' || ${q ?? ''} || '%')
          ORDER BY ordinal LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`,
        prisma.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM "KbChunk"
          WHERE "documentId" = ${id}
            AND (${section ?? null}::text IS NULL OR section = ${section ?? null})
            AND (${q ?? null}::text IS NULL OR to_tsvector('english', text) @@ websearch_to_tsquery('english', ${q ?? ''}) OR text ILIKE '%' || ${q ?? ''} || '%')`.then((r) => r[0]?.n ?? 0),
      ])
    : await Promise.all([
        prisma.kbChunk.findMany({ where: { documentId: id }, orderBy: { ordinal: 'asc' }, skip: (page - 1) * PAGE, take: PAGE, select: { id: true, ordinal: true, section: true, page: true, text: true } }),
        Promise.resolve(d._count.chunks),
      ]);
  const keep = { q, section: target ? undefined : section };
  const from = total ? (page - 1) * PAGE + 1 : 0;
  const sectioned = outline.some((o) => o.section);

  return (
    <>
      <PassageAnchor docId={d.id} />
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

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        {sectioned && (
          <nav aria-label="Sections" className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto">
            <div className="label mb-2 flex items-center gap-1.5"><ListTree className="h-3.5 w-3.5" />Sections</div>
            <ul className="space-y-0.5 text-sm">
              <li><Link href={urlWith(`/knowledge/${d.id}`, { q })} className={`flex justify-between gap-2 rounded-md px-2 py-1 ${!section ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}><span>All passages</span><span className="tabular-nums">{d._count.chunks}</span></Link></li>
              {outline.filter((o) => o.section).sort(byOutline).map((o) => (
                <li key={o.section}>
                  <Link href={urlWith(`/knowledge/${d.id}`, { q, section: o.section! })} className={`flex justify-between gap-2 rounded-md px-2 py-1 ${section === o.section ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'} ${/^\d+\.\d/.test(o.section!) ? 'pl-5' : ''}`}>
                    <span className="min-w-0 truncate" title={o.section!}>{o.section}</span><span className="shrink-0 tabular-nums">{o.n}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <AutoForm action={`/knowledge/${d.id}`} className="min-w-0 flex-1 sm:max-w-md">
              {section && <input type="hidden" name="section" value={section} />}
              <SearchInput className="input h-9" type="search" name="q" value={q} placeholder="Search this document, e.g. “tuberculosis screening”" aria-label="Search this document" />
            </AutoForm>
            {(q || section) && <Link href={`/knowledge/${d.id}`} className="btn btn-ghost h-9 text-xs"><X className="h-3.5 w-3.5" />Clear</Link>}
            <span className="ml-auto text-xs text-muted-foreground">{total ? `${from}–${from + rows.length - 1} of ${total}` : 'No passages'}{filtered ? ` matching${section ? ` in ${section}` : ''}${q ? ` “${q}”` : ''}` : ''}</span>
          </div>
          {!rows.length ? <p className="panel p-6 text-sm text-muted-foreground">No passage matches. Try fewer or other words, or another section.</p> : (
            <ol className="space-y-2">
              {rows.map((c) => (
                <li key={c.id} id={`p-${c.id}`} className={`panel scroll-mt-20 p-3 text-sm target:ring-2 target:ring-primary ${sp.passage === c.id ? 'ring-2 ring-primary' : ''}`}>
                  <div className="muted mb-1 flex flex-wrap gap-x-1 text-xs"><span>#{c.ordinal + 1}</span>{c.section && <Link href={urlWith(`/knowledge/${d.id}`, { section: c.section })} className="hover:text-foreground">· {c.section}</Link>}{c.page && <span>· p. {c.page}</span>}</div>
                  <p className="leading-relaxed">{marked(c.text, q)}</p>
                </li>
              ))}
            </ol>
          )}
          <Pagination page={page} pageSize={PAGE} total={total} href={(n) => urlWith(`/knowledge/${d.id}`, { ...keep, page: n })} />
        </div>
      </div>
    </>
  );
}
