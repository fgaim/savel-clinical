import Link from 'next/link';
import { Newspaper, FileDown, FileCode2 } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { briefTeaser } from '@/lib/brief-teaser';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { getSetting } from '@/lib/settings';
import { parseSimpleCron, asmaraTime, WEEKDAYS } from '@/lib/schedules';
import { Badge, PageHeader, Empty, timeAgo, Pagination, pageParam, urlWith } from '@/components/ui';
import { ViewSwitcher, viewParam, MonthCalendar, monthParam, TileGrid } from '@/components/views';

export default async function Briefs({ searchParams }: { searchParams: Promise<{ queued?: string; page?: string; kind?: string; mode?: string; month?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const page = pageParam(sp.page);
  const mode = viewParam(sp.mode);
  const month = monthParam(sp.month);
  const where = sp.kind === 'DAILY' || sp.kind === 'WEEKLY' ? { kind: sp.kind as 'DAILY' | 'WEEKLY' } : {};
  const monthBriefs = mode === 'calendar' ? await prisma.brief.findMany({ where: { ...where, date: { gte: month.start, lt: month.end } }, select: { id: true, date: true, kind: true } }) : [];
  const [daily, weekly] = (await Promise.all([getSetting<string>('schedule.dailyBrief'), getSetting<string>('schedule.weeklyBrief')])).map(parseSimpleCron);
  const [briefs, total, subscribers] = await Promise.all([prisma.brief.findMany({ where, orderBy: { date: 'desc' }, take: 20, skip: (page - 1) * 20 }), prisma.brief.count({ where }), prisma.subscriber.count({ where: { status: 'ACTIVE', weekly: true } })]);
  return (
    <>
      <PageHeader title="Situation Briefs" subtitle="The daily situation brief and the weekly digest of main events, by category. Read here or download as PDF." icon={Newspaper}>
        <ViewSwitcher base="/briefs" params={sp} view={mode} />
        {hasRole(user.role, 'ADMIN') && <Link className="btn" href="/admin/schedules">Schedules</Link>}
      </PageHeader>
      <div className="mb-4 flex gap-1">
        {[['', 'All'], ['DAILY', 'Daily'], ['WEEKLY', 'Weekly']].map(([k, label]) => (
          <Link key={k} href={urlWith('/briefs', { kind: k || undefined })} className={`rounded-lg px-3 py-1.5 text-sm ${(sp.kind ?? '') === k ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{label}</Link>
        ))}
      </div>
      {(daily || weekly) && (
        <p className="mb-4 text-sm text-muted-foreground">
          {daily && <>The daily brief is written every day at {asmaraTime(daily.time)} Asmara time ({daily.time} UTC). </>}
          {weekly && weekly.weekday !== undefined && <>The weekly digest comes on {WEEKDAYS[weekly.weekday]}s at {asmaraTime(weekly.time)}. </>}
          Get them by email under <Link className="text-primary hover:underline" href="/settings/notifications">Settings → Notifications</Link>.
        </p>
      )}
      {mode === 'calendar' ? (
        <MonthCalendar entries={monthBriefs.map((b) => ({ date: b.date, title: b.kind === 'WEEKLY' ? 'Weekly digest' : 'Daily brief' }))} month={month} preview={2}
          monthHref={(k) => urlWith('/briefs', { ...sp, mode: 'calendar', month: k })}
          dayHref={(d) => { const b = monthBriefs.find((x) => x.date.toISOString().slice(0, 10) === d); return b ? `/briefs/${b.id}` : '/briefs'; }} />
      ) : !briefs.length ? <Empty icon={Newspaper}>No briefs yet.</Empty> : mode === 'tiles' ? (
        <TileGrid>
          {briefs.map((b) => {
            const theme = briefTeaser(b.markdown);
            return (
              <li key={b.id} className="panel group flex flex-col justify-between p-4 transition-colors hover:border-primary/40">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge cls={b.kind === 'WEEKLY' ? 'bg-accent/15 text-accent' : 'bg-primary/15 text-primary'}>{b.kind === 'WEEKLY' ? 'weekly' : 'daily'}</Badge>
                    {b.archive && <Badge cls="bg-zinc-500/15">archive</Badge>}
                    {b.kind === 'WEEKLY' && !b.archive && (b.communitySentAt
                      ? <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">sent to community</Badge>
                      : subscribers > 0 && <Badge cls="bg-amber-500/15 text-amber-700 dark:text-amber-300">awaiting approval</Badge>)}
                  </div>
                  <Link className="mt-2 block text-base font-semibold group-hover:text-primary" href={`/briefs/${b.id}`}>
                    {b.kind === 'WEEKLY' ? 'Weekly digest' : 'Daily brief'} · {b.date.toISOString().slice(0, 10)}
                  </Link>
                  {theme && <p className="mt-1.5 line-clamp-3 text-xs text-muted-foreground">{theme}</p>}
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>{b.itemCount} items{b.archive ? '' : ` · ${timeAgo(b.createdAt)}`}</span>
                  <a href={`/api/briefs/${b.id}/pdf`} className="btn h-7 px-2 text-xs" title="Download PDF"><FileDown className="h-3.5 w-3.5" />PDF</a>
                </div>
              </li>
            );
          })}
        </TileGrid>
      ) : (
        <ul className="space-y-2">
          {briefs.map((b) => {
            const theme = briefTeaser(b.markdown);
            return (
              <li key={b.id} className="panel flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Badge cls={b.kind === 'WEEKLY' ? 'bg-accent/15 text-accent' : 'bg-primary/15 text-primary'}>{b.kind === 'WEEKLY' ? 'weekly' : 'daily'}</Badge>
                    {b.archive && <span title="Built later from the posts published that week"><Badge cls="bg-zinc-500/15">archive</Badge></span>}
                    {b.kind === 'WEEKLY' && !b.archive && (b.communitySentAt
                      ? <span title={`Sent to ${b.communitySentTo} subscribers`}><Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">sent to community</Badge></span>
                      : subscribers > 0 && <span title="An editor approves it before it goes to the community list"><Badge cls="bg-amber-500/15 text-amber-700 dark:text-amber-300">awaiting approval</Badge></span>)}
                    <Link className="font-medium hover:text-primary" href={`/briefs/${b.id}`}>{b.date.toISOString().slice(0, 10)}</Link>
                    <span className="text-xs text-muted-foreground">· {b.itemCount} items{b.archive ? '' : ` · ${timeAgo(b.createdAt)}`}</span>
                  </div>
                  {theme && <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">{theme}</p>}
                </div>
                {/* <a href={`/api/briefs/${b.id}/html`} className="btn btn-ghost h-8" title="Download HTML"><FileCode2 className="h-4 w-4" /></a> */}
                <a href={`/api/briefs/${b.id}/pdf`} className="btn h-8" title="Download PDF"><FileDown className="h-4 w-4" />PDF</a>
              </li>
            );
          })}
        </ul>
      )}
      {mode !== 'calendar' && <Pagination page={page} pageSize={20} total={total} href={(p) => urlWith('/briefs', { kind: sp.kind, mode: mode === 'list' ? undefined : mode, page: p })} />}
    </>
  );
}
