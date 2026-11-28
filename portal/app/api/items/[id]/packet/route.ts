import { requireApiAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { buildPacket } from '@/lib/packets';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const it = await prisma.item.findUnique({ where: { id }, include: { drafts: { orderBy: { updatedAt: 'desc' } } } });
  if (!it) return apiError(404, 'not found');
  await audit(user.id, 'packet.export', `item:${id}`);
  const md = buildPacket(`Evidence packet: ${it.title || it.url}`.slice(0, 200), [it], config.appUrl());
  return new Response(md, { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="erena-packet-${id}.md"` } });
}
