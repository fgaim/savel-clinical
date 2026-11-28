import { requireApiAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { buildPacket } from '@/lib/packets';

/** Every item attributed to the entity whose final (or proposed) action is Report. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const e = await prisma.entity.findUnique({ where: { id }, select: { displayName: true } });
  if (!e) return apiError(404, 'not found');
  const items = await prisma.item.findMany({
    where: { entityId: id, OR: [{ finalAction: 'FLAG' }, { finalAction: null, action: 'FLAG' }] },
    include: { drafts: { orderBy: { updatedAt: 'desc' } } },
    orderBy: { occurredAt: 'asc' },
  });
  if (!items.length) return apiError(404, 'no flagged items for this entity');
  await audit(user.id, 'packet.export', `entity:${id}`, { items: items.length });
  const md = buildPacket(`Evidence packet: ${e.displayName}`, items, config.appUrl());
  return new Response(md, { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="erena-packet-entity-${id}.md"` } });
}
