import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { requirePublicSite } from '@/lib/public-site';
import { byline } from '@/lib/articles';
import { ARTICLE_DATE } from '@/lib/article-report';
import type { PublishedArticle } from '@/lib/article-publish';

export const metadata = { title: 'Articles · erena.fyi', description: 'Long-form articles, every source linked.' };

/** Published articles, newest first (E209 phase 2). */
export default async function PublicArticles() {
  await requirePublicSite();
  const rows = await prisma.article.findMany({ where: { publishedAt: { not: null } }, orderBy: { publishedAt: 'desc' }, take: 100, select: { slug: true, published: true, retractedAt: true } });
  return (
    <>
      <h1 className="text-2xl font-semibold">Articles</h1>
      <p className="muted mt-2 text-sm">Long-form analysis, every source linked in the text.</p>
      {!rows.length ? <p className="muted mt-6">No articles published yet.</p> : (
        <ul className="mt-6 space-y-4">
          {rows.map((r) => {
            const p = r.published as PublishedArticle;
            return (
              <li key={r.slug} className="panel p-5">
                <div className="muted text-xs">{byline(p.authors)} · {ARTICLE_DATE.format(new Date(`${p.date}T00:00:00Z`))}{r.retractedAt ? ' · retracted' : ''}</div>
                <Link href={`/p/articles/${r.slug}`} className="mt-1 block text-lg font-semibold hover:underline">{p.title}</Link>
                {p.dek && <p className="mt-2 text-sm">{p.dek}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
