/**
 * Notifications (erena E123): what each person should be on top of. Raised for mentions,
 * assignments, comments on flags someone follows, new red flags for a clinician's patients,
 * patient-reported data, and rule versions that wait for a second person. Never throws: a failed
 * notification must not undo the action that raised it. Emails never carry clinical content:
 * only the title and a link.
 */
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { sendEmail } from '@/lib/email';
import { createLogger } from '@/lib/logger';
import type { NotificationType } from '@/generated/prisma/client';

const log = createLogger('notify');

/** Types worth an email for people who opted in; the rest wait in the app. */
const EMAILED: NotificationType[] = ['MENTION', 'ASSIGNED', 'FLAG_RED', 'RULESET_REVIEW'];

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
      const link = n.href ? `\n\n[Open in Savel Clinical](${config.appUrl()}${n.href})` : '';
      // One message per recipient so addresses are never disclosed to each other.
      for (const u of users.filter((x) => x.emailNotifications)) await sendEmail(u.email, n.title, `${link}\n\n---\nTurn these emails off in Settings → Notifications.`);
    }
    return users.length;
  } catch (e) {
    log.warn({ err: (e as Error).message, type: n.type }, 'notification failed');
    return 0;
  }
}

/** Everyone following a flag: its assignees, the people who commented on it, and the patient's primary clinician. */
export async function flagFollowers(flagId: string): Promise<string[]> {
  const [assignees, commenters, flag] = await Promise.all([
    prisma.flagAssignee.findMany({ where: { flagId }, select: { userId: true } }),
    prisma.comment.findMany({ where: { flagId, deletedAt: null }, select: { authorId: true }, distinct: ['authorId'] }),
    prisma.clinicalFlag.findUnique({ where: { id: flagId }, select: { patient: { select: { primaryClinicianId: true } } } }),
  ]);
  return [...new Set([...assignees.map((a) => a.userId), ...commenters.map((c) => c.authorId), flag?.patient.primaryClinicianId].filter((x): x is string => !!x))];
}

export async function unreadCount(userId: string): Promise<number> {
  return prisma.notification.count({ where: { userId, readAt: null } });
}
