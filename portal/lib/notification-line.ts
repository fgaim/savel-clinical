import type { NotificationType } from '@/generated/prisma/client';
import { factCheckTag, readFactCheckTitle, type Verdict } from '@/lib/fact-check-words';

export type NotificationLine = { text: string; tag: string; tone: 'good' | 'bad' | 'warn' | 'info' };

// Color means "a response is needed": true claims and open questions stay neutral.
const TONE: Record<Verdict, NotificationLine['tone']> = { SUPPORTED: 'info', REFUTED: 'bad', MISLEADING: 'warn', UNVERIFIED: 'info' };

const TAG: Record<NotificationType, string> = {
  MENTION: 'mentioned you', ASSIGNED: 'for you', COMMENT: 'comment', DRAFT_READY: 'draft to check',
  DRAFT_APPROVED: 'ready to post', FACT_CHECK_READY: 'fact-check', CLAIM_RESURFACED: 'answered before', SYSTEM: 'platform',
};

/**
 * A notification as one compact line: the item it is about, and a short tag for what happened.
 * The body names the item (or quotes the comment); the title is the full sentence, kept for the
 * Notifications page and email.
 */
export function notificationLine(n: { type: NotificationType; title: string; body: string | null }): NotificationLine {
  if (n.type === 'FACT_CHECK_READY') {
    const v = readFactCheckTitle(n.title);
    return { text: n.body || n.title, tag: v ? factCheckTag(v.verdict, v.confidence) : TAG.FACT_CHECK_READY, tone: v ? TONE[v.verdict] : 'info' };
  }
  // Mentions and comments: the title names who and which item; the body is only the excerpt.
  const text = n.type === 'MENTION' || n.type === 'COMMENT' || n.type === 'ASSIGNED' || n.type === 'SYSTEM' ? n.title : n.body || n.title;
  return { text, tag: TAG[n.type], tone: n.type === 'DRAFT_APPROVED' ? 'good' : n.type === 'SYSTEM' ? 'warn' : 'info' };
}
