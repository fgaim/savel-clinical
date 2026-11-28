import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { articleHtml } from '@/lib/article-report';

/** The article as a self-contained HTML file (download, editors and admins). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth('EDITOR');
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  try {
    const r = await articleHtml(id);
    await audit(user.id, 'article.download', `article:${id}`, { format: 'html' });
    return new Response(r.html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': `attachment; filename="${r.filename}.html"`, 'X-Content-Type-Options': 'nosniff' } });
  } catch {
    return apiError(404, 'article not found');
  }
}
