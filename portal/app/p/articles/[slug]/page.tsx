import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { Markdown } from '@/components/markdown';
import { requirePublicSite } from '@/lib/public-site';
import { byline } from '@/lib/articles';
import { ARTICLE_DATE } from '@/lib/article-report';
import { withFigureUrls } from '@/lib/article-figures';
import { publicArticlePath, type Correction, type PublishedArticle } from '@/lib/article-publish';

async function load(slug: string) {
  const a = await prisma.article.findUnique({ where: { slug }, select: { id: true, slug: true, published: true, publishedAt: true, publishedUpdatedAt: true, retractedAt: true, corrections: true, canonicalUrl: true, publishedAudioHash: true, publishedAudioStatus: true, publishedAudioSeconds: true } });
  return a?.publishedAt && a.published ? { ...a, p: a.published as PublishedArticle, publishedAt: a.publishedAt } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await load(slug);
  if (!a) return {};
  const url = `${config.appUrl()}${publicArticlePath(a.slug)}`;
  const image = a.p.imageName ? `${url}/figures/${encodeURIComponent(a.p.imageName)}` : undefined;
  return {
    title: `${a.p.title} · erena.fyi`,
    description: a.p.dek ?? undefined,
    alternates: { canonical: a.canonicalUrl ?? url },
    openGraph: { type: 'article', title: a.p.title, description: a.p.dek ?? undefined, url, images: image ? [{ url: image, alt: a.p.imageCaption ?? '' }] : undefined, publishedTime: a.publishedAt.toISOString(), authors: a.p.authors },
    twitter: { card: image ? 'summary_large_image' : 'summary', title: a.p.title, description: a.p.dek ?? undefined, images: image ? [image] : undefined },
  };
}

/** A published article on the public site (E209 phase 2): the version as published, with its corrections. */
export default async function PublicArticle({ params }: { params: Promise<{ slug: string }> }) {
  await requirePublicSite();
  const { slug } = await params;
  const a = await load(slug);
  if (!a) notFound();
  const base = `${publicArticlePath(a.slug)}/figures`;
  const corrections = (a.corrections ?? []) as Correction[];
  return (
    <article lang={a.p.lang}>
      {a.retractedAt && <div className="mb-4 rounded-md bg-red-600/10 p-3 text-sm font-medium text-red-700 dark:text-red-300">This article has been retracted. See the note below.</div>}
      <p className="muted text-xs">{byline(a.p.authors)} · {ARTICLE_DATE.format(new Date(`${a.p.date}T00:00:00Z`))}{a.publishedUpdatedAt ? ` · updated ${ARTICLE_DATE.format(a.publishedUpdatedAt)}` : ''}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{a.p.title}</h1>
      {a.p.dek && <p className="mt-3 text-lg">{a.p.dek}</p>}
      {/* The published version read aloud, once its recording is ready (made when it was published). */}
      {a.publishedAudioStatus === 'READY' && a.publishedAudioHash && !a.retractedAt && (
        <section aria-label="Listen to this article" className="panel mt-5 p-3">
          <p className="text-sm font-medium">Listen to this article<span className="muted font-normal"> · AI narration{a.publishedAudioSeconds ? ` · ${Math.max(1, Math.round(a.publishedAudioSeconds / 60))} min` : ''}</span></p>
          <audio controls preload="none" className="mt-2 w-full" src={`${publicArticlePath(a.slug)}/audio?v=${a.publishedAudioHash}`}>
            <a href={`${publicArticlePath(a.slug)}/audio?v=${a.publishedAudioHash}`}>Download the audio</a>
          </audio>
        </section>
      )}
      {a.p.imageName && (
        <figure className="mt-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- the article's own figure */}
          <img src={`${base}/${encodeURIComponent(a.p.imageName)}`} alt={a.p.imageCaption ?? ''} className="max-h-[32rem] w-full rounded-md object-contain" />
          {(a.p.imageCaption || a.p.imageCredit) && <figcaption className="muted mt-1.5 text-xs">{a.p.imageCaption}{a.p.imageCredit && <span className="opacity-80"> {a.p.imageCredit}</span>}</figcaption>}
        </figure>
      )}
      <div className="mt-6 font-serif"><Markdown figures>{withFigureUrls(a.p.markdown, base)}</Markdown></div>
      {corrections.length > 0 && (
        <section className="mt-8 border-t border-[var(--border)] pt-4">
          <h2 className="font-semibold">Corrections and updates</h2>
          <ul className="mt-2 space-y-1 text-sm">{corrections.map((c, i) => <li key={i}><span className="muted">{c.at.slice(0, 10)}:</span> {c.note}</li>)}</ul>
        </section>
      )}
    </article>
  );
}
