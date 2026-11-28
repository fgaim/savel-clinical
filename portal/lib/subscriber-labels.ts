import type { Subscriber, SubscriberStatus } from '@/generated/prisma/client';
import type { SubscriberRow } from '@/components/tables/subscribers-table';
import { timeAgo } from '@/components/ui';

export const SUBSCRIBER_STATUS: Record<SubscriberStatus, { label: string; cls: string }> = {
  INVITED: { label: 'invited', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  ACTIVE: { label: 'subscribed', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  UNSUBSCRIBED: { label: 'unsubscribed', cls: 'bg-zinc-500/10 muted' },
  DISABLED: { label: 'disabled', cls: 'bg-red-500/10 text-red-700 dark:text-red-300' },
};

type Person = { name: string | null; email: string } | null;
const who = (u: Person) => u?.name || u?.email || 'someone';

/** A subscriber as a table row, with its history in words (who added, disabled, when). */
export function subscriberRow(s: Subscriber & { invitedBy: Person; disabledBy: Person }): SubscriberRow {
  const history: SubscriberRow['history'] = [{ text: `Added ${timeAgo(s.createdAt)} by ${who(s.invitedBy)}` }];
  if (s.confirmedAt) history.push({ text: `Confirmed ${timeAgo(s.confirmedAt)}` });
  if (s.disabledAt) history.push({ text: `Disabled ${timeAgo(s.disabledAt)} by ${who(s.disabledBy)}`, warn: true });
  if (s.unsubscribedAt && s.status === 'UNSUBSCRIBED') history.push({ text: `Unsubscribed themselves ${timeAgo(s.unsubscribedAt)}` });
  return {
    id: s.id, name: s.name ?? '', email: s.email, affiliation: s.affiliation, status: s.status, statusLabel: SUBSCRIBER_STATUS[s.status].label, statusCls: SUBSCRIBER_STATUS[s.status].cls,
    weekly: s.weekly, daily: s.daily, history, notSent: s.status === 'INVITED' && !s.invitedAt,
  };
}
