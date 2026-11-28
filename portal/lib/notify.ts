/**
 * Notifications (E123): what each person should be on top of. Raised for mentions,
 * assignments, comments on items someone follows, agent drafts that are ready, and drafts
 * that wait for a second person. Never throws: a failed notification must not undo the
 * action that raised it.
 */
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { sendEmail } from '@/lib/email';
import { createLogger } from '@/lib/logger';
import type { NotificationType } from '@/generated/prisma/client';

const log = createLogger('notify');

/** Types worth an email for people who opted in; the rest wait in the app. */
const EMAILED: NotificationType[] = ['MENTION', 'ASSIGNED'];

export type NotifyInput = { type: NotificationType; title: string; body?: string; href?: string; actorId?: string | null };

export async function notify(userIds: (string | null | undefined)[], n: NotifyInput): Promise<number> {
  try {
    const ids = [...new Set(userIds.filter((u): u is string => !!u && u !== n.actorId))];
    if (!ids.length) return 0;
    const users = await prisma.user.findMany({ where: { id: { in: ids }, status: 'ACTIVE' }, select: { id: true, email: true, emailNotifications: true } });
    if (!users.length) return 0;
    const body = n.body ? n.body.slice(0, 280) : undefined;
    await prisma.notification.createMany({ data: users.map((u) => ({ userId: u.id, actorId: n.actorId ?? null, type: n.type, title: n.title, body, href: n.href })) });
    if (EMAILED.includes(n.type)) {
      const link = n.href ? `\n\n[Open in erena.fyi](${config.appUrl()}${n.href})` : '';
      // One message per recipient so addresses are never disclosed to each other.
      for (const u of users.filter((x) => x.emailNotifications)) await sendEmail(u.email, n.title, `${body ?? ''}${link}\n\n---\nTurn these emails off in Settings → Notifications.`);
    }
    return users.length;
  } catch (e) {
    log.warn({ err: (e as Error).message, type: n.type }, 'notification failed');
    return 0;
  }
}

/** Everyone following an item: its assignees and the people who commented on it. */
export async function itemFollowers(itemId: string): Promise<string[]> {
  const [assignees, commenters] = await Promise.all([
    prisma.itemAssignee.findMany({ where: { itemId }, select: { userId: true } }),
    prisma.comment.findMany({ where: { itemId, deletedAt: null }, select: { authorId: true }, distinct: ['authorId'] }),
  ]);
  return [...new Set([...assignees.map((a) => a.userId), ...commenters.map((c) => c.authorId)])];
}

export async function unreadCount(userId: string): Promise<number> {
  return prisma.notification.count({ where: { userId, readAt: null } });
}
