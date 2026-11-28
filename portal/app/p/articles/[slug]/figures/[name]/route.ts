import { getSetting } from '@/lib/settings';
import { prisma } from '@/lib/prisma';
import { apiError } from '@/lib/api-error';
import { publishedFigureNames, type PublishedArticle } from '@/lib/article-publish';

/** A figure of a published article, on the public site (E209 phase 2): only those the published version shows. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; name: string }> }) {
  if (!(await getSetting<boolean>('public.siteEnabled'))) return apiError(404, 'Not found');
  const { slug, name } = await params;
  const a = await prisma.article.findUnique({ where: { slug }, select: { id: true, published: true, publishedAt: true } });
  const figure = decodeURIComponent(name);
  if (!a?.publishedAt || !a.published || !publishedFigureNames(a.published as PublishedArticle).includes(figure)) return apiError(404, 'Not found');
  const f = await prisma.articleFigure.findUnique({ where: { articleId_name: { articleId: a.id, name: figure } }, select: { mime: true, data: true } });
  if (!f) return apiError(404, 'Not found');
  return new Response(new Uint8Array(f.data), {
    headers: { 'Content-Type': f.mime, 'Content-Length': String(f.data.length), 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
  });
}
