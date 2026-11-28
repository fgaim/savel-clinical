import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { articlePdf } from '@/lib/article-report';

/** The article typeset as a PDF by the WeasyPrint sidecar (E209). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  try {
    const r = await articlePdf(id);
    await audit(user.id, 'article.download', `article:${id}`, { format: 'pdf' });
    return new Response(r.pdf, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${r.filename}.pdf"` } });
  } catch (e) {
    return apiError(502, `could not render PDF: ${(e as Error).message.slice(0, 200)}`);
  }
}
