import Link from 'next/link';
import { LayoutDashboard, MessageSquareWarning, Flag, Megaphone, SearchCheck, Rss, Newspaper, Users, Database, ArrowRight, Bell, UserCheck, FilePenLine, BadgeCheck } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { briefTeaser } from '@/lib/brief-teaser';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { ItemRow } from '@/components/item-row';
import { ACTION_META, PageHeader, Empty } from '@/components/ui';
import { toPostText } from '@/lib/plain-text';
import { queueWhere, waitingWhere, openItem } from '@/lib/queues';
import { notificationLine, type NotificationLine } from '@/lib/notification-line';
import { Ago } from '@/components/when';

const LINE_TONE: Record<NotificationLine['tone'], string> = {
  good: 'text-emerald-700 dark:text-emerald-400',
  bad: 'text-red-700 dark:text-red-400',
  warn: 'text-amber-700 dark:text-amber-400',
  info: 'text-foreground',
};

export default async function Dashboard() {
  const user = await requireAuth();
  const since = new Date(Date.now() - 86_400_000);
  const [collected24, relevant24, rebutReady, factCheck, flag, amplify, top, failing, brief, proposed] = await Promise.all([
    prisma.item.count({ where: { collectedAt: { gte: since }, bootstrapRunId: null } }),
    prisma.item.count({ where: { collectedAt: { gte: since }, bootstrapRunId: null, relevance: { gte: 4 } } }),
    prisma.item.count({ where: waitingWhere('REBUT') }),
    prisma.item.count({ where: queueWhere('REBUT', 'check') }),
    prisma.item.count({ where: waitingWhere('FLAG') }),
    prisma.item.count({ where: waitingWhere('AMPLIFY') }),
    prisma.item.findMany({ where: { AND: [openItem(), { occurredAt: { gte: new Date(Date.now() - 3 * 86_400_000) } }] }, include: { source: { select: { name: true } }, entity: { select: { id: true, displayName: true } } }, orderBy: { score: 'desc' }, take: 5 }),
    prisma.source.count({ where: { enabled: true, consecutiveFailures: { gt: 0 } } }),
    prisma.brief.findFirst({ where: { kind: 'DAILY' }, orderBy: { date: 'desc' } }),
    prisma.entity.count({ where: { status: 'PROPOSED' } }),
  ]);
  const [mine, unread, toCheck, toPost] = await Promise.all([
    prisma.item.findMany({
      where: { assignees: { some: { userId: user.id } }, ...openItem() },
      select: { id: true, title: true, oneLiner: true, action: true, finalAction: true },
      orderBy: { score: 'desc' }, take: 5,
    }),
    prisma.notification.findMany({ where: { userId: user.id, readAt: null }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, type: true, title: true, body: true, createdAt: true } }),
    prisma.draft.count({ where: { status: 'DRAFT', item: openItem() } }),
    // Approved drafts are ready for any member to copy and post on the platform where it is needed.
    prisma.draft.count({ where: { status: 'APPROVED' } }),
  ]);
  const theme = brief ? briefTeaser(brief.markdown) : null;
  const tiles = [
    { href: '/queue/rebut', icon: MessageSquareWarning, n: rebutReady, tone: 'text-amber-500', ...ACTION_META.REBUT, label: 'Rebut' },
    { href: '/queue/flag', icon: Flag, n: flag, tone: 'text-red-500', ...ACTION_META.FLAG, label: 'Flag' },
    { href: '/queue/amplify', icon: Megaphone, n: amplify, tone: 'text-emerald-500', ...ACTION_META.AMPLIFY, label: 'Amplify' },
  ];
  return (
    <>
      <PageHeader title={`Selam${user.name ? `, ${user.name.split(' ')[0]}` : ''}`} subtitle="What needs the team's attention right now." icon={LayoutDashboard} />

      <section className="panel mb-6 p-4" aria-labelledby="for-you">
        <h2 id="for-you" className="font-semibold">For you</h2>
        <div className="mt-3 grid gap-4 md:grid-cols-3">
          <div>
            <div className="label flex items-center gap-1.5"><Bell className="h-3.5 w-3.5" />Unread</div>
            {unread.length ? (
              <ul className="mt-1.5 space-y-1 text-sm">
                {/* One line each: the item, and a short tag for what happened (lib/notification-line). */}
                {unread.map((n) => {
                  const l = notificationLine(n);
                  return (
                    <li key={n.id}>
                      <a className="group flex items-center gap-2" href={`/notifications/open/${n.id}`} title={`${l.tag}: ${n.title}`}>
                        {/* Color is the cue; the tag stays for screen readers and on hover. */}
                        <span className={`min-w-0 flex-1 truncate group-hover:underline ${LINE_TONE[l.tone]}`}>{l.text}</span>
                        <span className="sr-only">({l.tag})</span>
                      </a>
                    </li>
                  );
                })}
                <li><Link className="text-xs text-primary hover:underline" href="/notifications">All notifications →</Link></li>
              </ul>
            ) : <p className="mt-1.5 text-sm text-muted-foreground">You are all caught up.</p>}
          </div>
          <div>
            <div className="label flex items-center gap-1.5"><UserCheck className="h-3.5 w-3.5" />Asked of you</div>
            {mine.length ? (
              <ul className="mt-1.5 space-y-1 text-sm">
                {mine.map((it) => <li key={it.id}><Link className="line-clamp-1 hover:text-primary" href={`/items/${it.id}`}>{it.title || it.oneLiner || 'Untitled item'}</Link></li>)}
              </ul>
            ) : <p className="mt-1.5 text-sm text-muted-foreground">Nothing assigned to you. Open an item and pick <span className="font-medium">Me</span> to take it.</p>}
          </div>
          <div className="space-y-2 text-sm">
            <Link href="/drafts?status=DRAFT" className="flex items-center justify-between rounded-lg border border-border p-2.5 hover:border-primary/40">
              <span className="flex items-center gap-2"><FilePenLine className="h-4 w-4 text-primary" />Agent drafts to check</span><span className="font-semibold tabular-nums">{toCheck}</span>
            </Link>
            <Link href="/drafts?status=APPROVED" className="flex items-center justify-between rounded-lg border border-border p-2.5 hover:border-primary/40">
              <span className="flex items-center gap-2"><BadgeCheck className="h-4 w-4 text-primary" />Approved, ready to post</span><span className="font-semibold tabular-nums">{toPost}</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Link href={brief ? `/briefs/${brief.id}` : '/briefs'} className="panel group flex flex-col p-4 transition-colors hover:border-primary/40">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 font-medium"><Newspaper className="h-4 w-4 text-primary" />Today’s brief</span>
            {brief ? <span className="text-xs text-muted-foreground"><Ago date={brief.createdAt} /></span> : <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />}
          </div>
          {brief ? (
            <>
              <div className="mt-3 line-clamp-4 text-sm">{theme ? toPostText(theme) : 'The day’s summary of what was said about Eritrea.'}</div>
              <span className="mt-auto pt-2 text-sm text-primary group-hover:underline">Read the brief →</span>
            </>
          ) : <p className="mt-3 text-sm text-muted-foreground">No brief yet. The first one is written at the next scheduled time.</p>}
        </Link>
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="panel group p-4 transition-colors hover:border-primary/40">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-medium"><t.icon className={`h-4 w-4 ${t.tone}`} />{t.label}</span>
              <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            <div className={`mt-3 text-4xl font-semibold tabular-nums ${t.n ? '' : 'text-muted-foreground'}`}>{t.n}</div>
            <p className="mt-2 text-xs text-muted-foreground">{t.desc} {t.who}</p>
          </Link>
        ))}
      </section>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <section className="xl:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Highest priority · last 3 days</h2>
            <Link href="/feed?sort=score" className="text-sm text-muted-foreground hover:text-foreground">Open feed →</Link>
          </div>
          {top.length ? <ul className="space-y-3">{top.map((it) => <ItemRow key={it.id} it={it} />)}</ul> : <Empty icon={Rss}>Nothing waiting. New items are triaged as sources are collected.</Empty>}
        </section>
        <aside className="space-y-4">
          <Link href="/queue/rebut?view=check" className="panel group block p-4 transition-colors hover:border-primary/40">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-semibold"><SearchCheck className="h-4 w-4 text-sky-500" />Needs fact-check</span>
              <span className={`text-2xl font-semibold tabular-nums ${factCheck ? '' : 'text-muted-foreground'}`}>{factCheck}</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Claims aimed at Eritrea the fact-checking agent could not settle: its notes say what to look for.</p>
          </Link>
          <div className="panel grid grid-cols-2 gap-3 p-4 text-sm">
            <div><div className="label">Collected · 24h</div><div className="mt-1 text-2xl font-semibold tabular-nums">{collected24}</div></div>
            <div><div className="label">Relevant · 24h</div><div className="mt-1 text-2xl font-semibold tabular-nums">{relevant24}</div></div>
          </div>
          <Link href="/entities?status=PROPOSED" className="panel flex items-center justify-between p-4 text-sm hover:border-primary/40">
            <span className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" />Actors awaiting confirmation</span><span className="font-semibold tabular-nums">{proposed}</span>
          </Link>
          {failing > 0 && hasRole(user.role, 'ADMIN') && (
            <Link href="/admin/sources" className="panel flex items-center justify-between border-destructive/40 p-4 text-sm">
              <span className="flex items-center gap-2"><Database className="h-4 w-4 text-destructive" />Sources failing</span><span className="font-semibold tabular-nums text-destructive">{failing}</span>
            </Link>
          )}
        </aside>
      </div>
    </>
  );
}
