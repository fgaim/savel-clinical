import type { NotificationType } from '@/generated/prisma/client';

export type NotificationLine = { text: string; tag: string; tone: 'good' | 'bad' | 'warn' | 'info' };

const TAG: Record<NotificationType, string> = {
  MENTION: 'mentioned you', ASSIGNED: 'for you', COMMENT: 'comment', FLAG_RED: 'red flag',
  PRO_SUBMITTED: 'patient-reported', BRIEF_READY: 'clinic brief', RULESET_REVIEW: 'approval needed', RULESET_DECIDED: 'rule version', SYSTEM: 'platform',
};

const TONE: Partial<Record<NotificationType, NotificationLine['tone']>> = { FLAG_RED: 'bad', RULESET_REVIEW: 'warn', SYSTEM: 'warn', RULESET_DECIDED: 'good' };

/**
 * A notification as one compact line (erena convention): what it is about, and a short tag for
 * what happened. The title is the full sentence, kept for the Notifications page and email.
 */
export function notificationLine(n: { type: NotificationType; title: string; body: string | null }): NotificationLine {
  const text = n.type === 'MENTION' || n.type === 'COMMENT' || n.type === 'ASSIGNED' || n.type === 'SYSTEM' ? n.title : n.body || n.title;
  return { text, tag: TAG[n.type], tone: TONE[n.type] ?? 'info' };
}
