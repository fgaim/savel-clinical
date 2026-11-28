import { requireApiAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { apiError } from '@/lib/api-error';

/** An article's figure, for members (E209). Its version is in ?v=, so it may be cached for a day. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'Unauthorized');
  const { id, name } = await params;
  const f = await prisma.articleFigure.findUnique({ where: { articleId_name: { articleId: id, name: decodeURIComponent(name) } }, select: { mime: true, data: true } });
  if (!f) return apiError(404, 'No such figure');
  return new Response(new Uint8Array(f.data), {
    headers: { 'Content-Type': f.mime, 'Content-Length': String(f.data.length), 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
  });
}
