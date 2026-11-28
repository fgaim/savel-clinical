import Link from 'next/link';
import { Bell, AtSign, UserPlus, MessageSquare, CheckCheck, TriangleAlert, Siren, ClipboardList, Newspaper, Scale, BadgeCheck } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { markNotificationsRead } from '@/app/actions';
import { PageHeader, Empty, urlWith, Pagination, pageParam } from '@/components/ui';
import type { NotificationType } from '@/generated/prisma/client';
import { Ago } from '@/components/when';

const ICON: Record<NotificationType, typeof Bell> = { MENTION: AtSign, ASSIGNED: UserPlus, COMMENT: MessageSquare, FLAG_RED: Siren, PRO_SUBMITTED: ClipboardList, BRIEF_READY: Newspaper, RULESET_REVIEW: Scale, RULESET_DECIDED: BadgeCheck, SYSTEM: TriangleAlert };

const PAGE_SIZE = 30;

export default async function Notifications({ searchParams }: { searchParams: Promise<{ view?: string; page?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth('NURSE')]);
  const all = sp.view === 'all';
  const page = pageParam(sp.page);
  const where = { userId: user.id, ...(all ? {} : { readAt: null }) };
  const [rows, unread, total] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    prisma.notification.count({ where }),
  ]);
  return (
    <>
      <PageHeader title="Notifications" subtitle="What you should be on top of: red flags for your patients, flags you were asked to look at, mentions, patient-reported data and rule versions waiting for approval." icon={Bell}>
        {unread > 0 && <form action={markNotificationsRead}><button className="btn"><CheckCheck className="h-4 w-4" />Mark all read</button></form>}
      </PageHeader>
      <div className="mb-4 flex gap-1">
        {([['unread', `Unread`, unread], ['all', 'All', null]] as const).map(([v, label, n]) => (
          <Link key={v} href={urlWith('/notifications', { view: v === 'unread' ? undefined : v })} className={`rounded-lg px-3 py-1.5 text-sm ${(v === 'all') === all ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>
            {label}{n !== null && <span className="ml-1.5 tabular-nums opacity-70">{n}</span>}
          </Link>
        ))}
      </div>
      {rows.length ? (
        <ul className="panel divide-y divide-border">
          {rows.map((n) => {
            const Icon = ICON[n.type];
            return (
              <li key={n.id}>
                <a href={`/notifications/open/${n.id}`} className={`flex gap-3 p-4 hover:bg-muted/50 ${n.readAt ? '' : 'bg-primary/5'}`}>
                  <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${n.readAt ? 'text-muted-foreground' : 'text-primary'}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm ${n.readAt ? '' : 'font-medium'}`}>{n.title}</span>
                    {n.body && <span className="mt-0.5 block truncate text-sm text-muted-foreground">{n.body}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground"><Ago date={n.createdAt} /></span>
                </a>
              </li>
            );
          })}
        </ul>
      ) : <Empty icon={Bell}>{all ? 'No notifications yet.' : 'You are all caught up.'}</Empty>}
      <Pagination page={page} pageSize={PAGE_SIZE} total={total} href={(p) => urlWith('/notifications', { view: all ? 'all' : undefined, page: p })} />
    </>
  );
}
