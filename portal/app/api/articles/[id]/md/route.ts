import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { articleFile } from '@/lib/articles';

/**
 * The article as a repository file (E209): front matter and Markdown, ready to save as
 * articles/<slug>/index.md (download, editors and admins).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth('EDITOR');
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const a = await prisma.article.findUnique({ where: { id } });
  if (!a) return apiError(404, 'article not found');
  await audit(user.id, 'article.download', `article:${id}`, { format: 'md' });
  return new Response(articleFile(a), { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="${a.slug}.md"`, 'X-Content-Type-Options': 'nosniff' } });
}
