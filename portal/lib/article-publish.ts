/**
 * Articles on the public site (E209 phase 2). Publishing copies the approved article as it stands
 * (Article.published), so editing it afterwards changes nothing public until an approved version
 * is published again. Corrections are logged publicly; a retraction keeps the page with a notice.
 */
import type { Article } from '@/generated/prisma/client';
import { placedFigures } from '@/lib/article-figures';

export type PublishedArticle = {
  title: string; dek: string | null; authors: string[]; date: string; lang: string; markdown: string;
  imageName: string | null; imageCaption: string | null; imageCredit: string | null;
};

export type Correction = { at: string; note: string };

type Source = Pick<Article, 'title' | 'dek' | 'authors' | 'date' | 'lang' | 'markdown' | 'imageName' | 'imageCaption' | 'imageCredit'>;

/** What the public site shows of an article: the parts a reader sees, nothing internal (no related posts or topics). */
export function snapshotOf(a: Source): PublishedArticle {
  return {
    title: a.title, dek: a.dek, authors: a.authors, date: a.date.toISOString().slice(0, 10), lang: a.lang, markdown: a.markdown,
    imageName: a.imageName, imageCaption: a.imageCaption, imageCredit: a.imageCredit,
  };
}

/** Whether the article now reads differently from its published version. */
export function differsFromPublished(a: Source & { published: unknown }): boolean {
  return !!a.published && JSON.stringify(snapshotOf(a)) !== JSON.stringify(a.published);
}

/** The figures a published version shows: its featured figure and those in its text. */
export function publishedFigureNames(p: PublishedArticle): string[] {
  return [...new Set([...(p.imageName ? [p.imageName] : []), ...placedFigures(p.markdown)])];
}

export const publicArticlePath = (slug: string) => `/p/articles/${slug}`;
