import Link from 'next/link';
import { requirePublicSite } from '@/lib/public-site';
import { prisma } from '@/lib/prisma';

type Correction = { at: string; note: string };

export default async function Corrections() {
  await requirePublicSite();
  const [pubs, articles] = await Promise.all([
    prisma.publication.findMany({ orderBy: { updatedAt: 'desc' } }),
    prisma.article.findMany({ where: { publishedAt: { not: null } }, select: { slug: true, published: true, corrections: true } }),
  ]);
  const rows = [
    ...pubs.flatMap((p) => ((p.corrections ?? []) as Correction[]).map((c) => ({ ...c, href: `/p/fact-checks/${p.slug}`, title: p.title }))),
    ...articles.flatMap((a) => ((a.corrections ?? []) as Correction[]).map((c) => ({ ...c, href: `/p/articles/${a.slug}`, title: (a.published as { title?: string } | null)?.title ?? a.slug }))),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <>
      <h1 className="text-2xl font-semibold">Corrections log</h1>
      <p className="muted mt-2 text-sm">Every correction and retraction, newest first.</p>
      {!rows.length ? <p className="muted mt-6">No corrections so far.</p> : (
        <ul className="mt-6 space-y-3">
          {rows.map((r, i) => <li key={i} className="panel p-4 text-sm"><span className="muted">{r.at.slice(0, 10)}</span> · <Link className="font-medium underline" href={r.href}>{r.title}</Link><p className="mt-1">{r.note}</p></li>)}
        </ul>
      )}
    </>
  );
}
