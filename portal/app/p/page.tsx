import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { requirePublicSite } from '@/lib/public-site';
import { Verdict } from '@/app/p/verdict';

export default async function PublicHome() {
  await requirePublicSite();
  const pubs = await prisma.publication.findMany({ where: { status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' }, take: 50 });
  const articles = await prisma.article.findMany({ where: { publishedAt: { not: null }, retractedAt: null }, orderBy: { publishedAt: 'desc' }, take: 3, select: { slug: true, published: true } });
  return (
    <>
      <section className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Eritrea first, grounded in fact.</h1>
        <p className="muted mt-3 max-w-2xl">Fact-checks of claims about Eritrea&apos;s sovereignty, borders and people, each sourced to the treaties, UN resolutions and arbitration rulings that settle them. <Link className="underline" href="/p/about">Why we exist</Link>.</p>
      </section>
      {articles.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-4 text-lg font-semibold">Latest articles</h2>
          <ul className="space-y-4">
            {articles.map((a) => {
              const p = a.published as { title: string; dek: string | null };
              return (
                <li key={a.slug} className="panel p-5">
                  <Link href={`/p/articles/${a.slug}`} className="block text-lg font-semibold hover:underline">{p.title}</Link>
                  {p.dek && <p className="mt-2 text-sm">{p.dek}</p>}
                </li>
              );
            })}
          </ul>
          <Link className="mt-3 inline-block text-sm underline" href="/p/articles">All articles</Link>
        </section>
      )}
      <h2 className="mb-4 text-lg font-semibold">Latest fact-checks</h2>
      {!pubs.length ? <p className="muted">No fact-checks published yet.</p> : (
        <ul className="space-y-4">
          {pubs.map((p) => (
            <li key={p.id} className="panel p-5">
              <div className="flex items-center gap-2 text-xs"><Verdict v={p.verdict} /><span className="muted">{p.publishedAt.toISOString().slice(0, 10)}</span></div>
              <Link href={`/p/fact-checks/${p.slug}`} className="mt-2 block text-lg font-semibold hover:underline">{p.title}</Link>
              {p.claimText && <p className="muted mt-1 text-sm">Claim: “{p.claimText}”</p>}
              <p className="mt-2 text-sm">{p.summary}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
