import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { config } from '@/lib/config';

/** Open a notification: mark it read, then go where it points (in-app paths only). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireAuth()]);
  const n = await prisma.notification.findFirst({ where: { id, userId: user.id }, select: { href: true, readAt: true } });
  if (n && !n.readAt) {
    await prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
    await audit(user.id, 'notifications.read', `user:${user.id}`, { id, count: 1 });
  }
  const to = n?.href && n.href.startsWith('/') && !n.href.startsWith('//') ? n.href : '/notifications';
  // The public origin, not the request's: behind the proxy the request URL is the container's.
  return NextResponse.redirect(new URL(to, config.appUrl()), 303);
}
