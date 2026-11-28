import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { prisma } from '@/lib/prisma';

/** The brief as written: its Markdown source (download, editors and admins). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth('EDITOR');
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const b = await prisma.brief.findUnique({ where: { id }, select: { kind: true, date: true, markdown: true } });
  if (!b) return apiError(404, 'brief not found');
  await audit(user.id, 'brief.download', `brief:${id}`, { format: 'md' });
  const filename = `erena-${b.kind === 'DAILY' ? 'daily' : 'weekly'}-${b.date.toISOString().slice(0, 10)}.md`;
  return new Response(b.markdown, { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"`, 'X-Content-Type-Options': 'nosniff' } });
}
