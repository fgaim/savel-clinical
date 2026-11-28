import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { Markdown } from '@/components/markdown';
import { requirePublicSite } from '@/lib/public-site';
import { Verdict } from '@/app/p/verdict';

type Correction = { at: string; note: string };

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await prisma.publication.findUnique({ where: { slug }, select: { title: true, summary: true } });
  return p ? { title: `${p.title} · erena.fyi`, description: p.summary } : {};
}

export default async function FactCheck({ params }: { params: Promise<{ slug: string }> }) {
  await requirePublicSite();
  const { slug } = await params;
  const p = await prisma.publication.findUnique({ where: { slug } });
  if (!p) notFound();
  const corrections = (p.corrections ?? []) as Correction[];
  return (
    <article>
      {p.status === 'RETRACTED' && <div className="mb-4 rounded-md bg-red-600/10 p-3 text-sm font-medium text-red-700 dark:text-red-300">This fact-check has been retracted. See the correction note below.</div>}
      <div className="flex items-center gap-2 text-xs"><Verdict v={p.verdict} /><span className="muted">Published {p.publishedAt.toISOString().slice(0, 10)}{p.updatedAt > p.publishedAt ? ` · updated ${p.updatedAt.toISOString().slice(0, 10)}` : ''}</span></div>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">{p.title}</h1>
      {p.claimText && <p className="mt-3 rounded-md border-l-4 border-[var(--flag-red)] bg-[var(--panel)] p-3 text-sm"><span className="font-semibold">The claim:</span> “{p.claimText}”</p>}
      <p className="mt-4 text-lg">{p.summary}</p>
      <div className="mt-6"><Markdown>{p.body}</Markdown></div>
      {corrections.length > 0 && (
        <section className="mt-8 border-t border-[var(--border)] pt-4">
          <h2 className="font-semibold">Corrections</h2>
          <ul className="mt-2 space-y-1 text-sm">{corrections.map((c, i) => <li key={i}><span className="muted">{c.at.slice(0, 10)}:</span> {c.note}</li>)}</ul>
        </section>
      )}
    </article>
  );
}
