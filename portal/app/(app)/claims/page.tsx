import Link from 'next/link';
import { Quote, Search } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { Badge, PageHeader, Empty, VeracityBadge, Pagination, pageParam, urlWith } from '@/components/ui';
import { ViewSwitcher, viewParam, MonthCalendar, monthParam } from '@/components/views';
import type { Claim, ClaimStatus, Prisma } from '@/generated/prisma/client';
import { AutoForm } from '@/components/auto-form';
import { Ago } from '@/components/when';

const STATUS: Record<string, [string, string]> = { OPEN: ['open', 'bg-amber-500/15 text-amber-700 dark:text-amber-300'], REBUTTED: ['rebutted', 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'], MONITORING: ['monitoring', 'bg-sky-500/15 text-sky-700 dark:text-sky-300'], DISMISSED: ['dismissed', 'bg-muted text-muted-foreground'] };

function Reach({ c }: { c: Claim }) {
  return <span className="text-xs text-muted-foreground tabular-nums">{c.occurrenceCount} item{c.occurrenceCount === 1 ? '' : 's'} · {c.sourceCount} source{c.sourceCount === 1 ? '' : 's'}</span>;
}

export default async function Claims({ searchParams }: { searchParams: Promise<{ status?: string; sort?: string; q?: string; min?: string; page?: string; mode?: string; month?: string; day?: string }> }) {
  const sp = await searchParams;
  const page = pageParam(sp.page);
  const mode = viewParam(sp.mode);
  const month = monthParam(sp.month ?? sp.day?.slice(0, 7));
  const where: Prisma.ClaimWhereInput = { status: (sp.status as ClaimStatus) || { not: 'DISMISSED' } };
  if (sp.q) where.canonicalText = { contains: sp.q, mode: 'insensitive' };
  if (sp.min) where.occurrenceCount = { gte: Number(sp.min) };
  if (sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day)) { const s = new Date(`${sp.day}T00:00:00Z`); where.firstSeen = { gte: s, lt: new Date(s.getTime() + 86_400_000) }; }
  const orderBy: Prisma.ClaimOrderByWithRelationInput[] = sp.sort === 'recent' ? [{ lastSeen: 'desc' }] : [{ sourceCount: 'desc' }, { occurrenceCount: 'desc' }, { lastSeen: 'desc' }];
  const size = mode === 'tiles' ? 24 : 30;
  const [claims, total, monthClaims] = await Promise.all([
    mode === 'calendar' ? Promise.resolve([]) : prisma.claim.findMany({ where, orderBy, take: size, skip: (page - 1) * size }),
    prisma.claim.count({ where }),
    mode === 'calendar' ? prisma.claim.findMany({ where: { ...where, firstSeen: { gte: month.start, lt: month.end } }, select: { firstSeen: true, canonicalText: true }, orderBy: { sourceCount: 'desc' }, take: 3000 }) : Promise.resolve([]),
  ]);
  return (
    <>
      <PageHeader title="Claims" subtitle="Each distinct claim, with every post that repeats it. Rebut a claim once; every occurrence links to it." icon={Quote}>
        <ViewSwitcher base="/claims" params={sp} view={mode} />
      </PageHeader>
      <AutoForm className="panel mb-4 flex flex-wrap items-center gap-2 p-2" action="/claims">
        {sp.mode && <input type="hidden" name="mode" value={sp.mode} />}
        <div className="relative min-w-56 flex-1"><Search className="absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" /><input className="input pl-9" name="q" defaultValue={sp.q} placeholder="Search claims…" /></div>
        <select className="input w-auto" name="status" defaultValue={sp.status ?? ''}>
          <option value="">Open, rebutted, monitoring</option>
          {Object.entries(STATUS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <select className="input w-auto" name="sort" defaultValue={sp.sort ?? ''}><option value="">Most widespread</option><option value="recent">Most recent</option></select>
        <select className="input w-auto" name="min" defaultValue={sp.min ?? ''}><option value="">Any reach</option><option value="2">2+ items</option><option value="5">5+ items</option></select>
      </AutoForm>
      {sp.day && <p className="mb-3 text-sm">First seen on <span className="font-medium">{sp.day}</span> · <Link className="text-primary hover:underline" href={urlWith('/claims', { ...sp, day: undefined, page: undefined })}>all dates</Link></p>}
      {mode === 'calendar' ? (
        <MonthCalendar entries={monthClaims.map((c) => ({ date: c.firstSeen, title: c.canonicalText }))} month={month}
          monthHref={(k) => urlWith('/claims', { ...sp, mode: 'calendar', month: k, page: undefined })}
          dayHref={(d) => urlWith('/claims', { ...sp, mode: undefined, month: undefined, day: d, page: undefined })} />
      ) : !claims.length ? <Empty icon={Quote}>No claims match. They are extracted automatically during triage.</Empty> : mode === 'tiles' ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {claims.map((c) => (
            <li key={c.id} className="panel flex flex-col p-4 transition-colors hover:border-primary/40">
              <div className="flex flex-wrap gap-1"><VeracityBadge v={c.veracity} /><Badge cls={STATUS[c.status][1]}>{STATUS[c.status][0]}</Badge>{c.veracitySetById && <Badge cls="bg-violet-500/15 text-violet-700 dark:text-violet-300">reviewed</Badge>}</div>
              <Link className="mt-2 line-clamp-4 text-sm font-semibold hover:text-primary" href={`/claims/${c.id}`}>“{c.canonicalText}”</Link>
              <div className="mt-auto flex items-center justify-between pt-3"><Reach c={c} /><span className="text-xs text-muted-foreground"><Ago date={c.lastSeen} /></span></div>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="space-y-2">
          {claims.map((c) => (
            <li key={c.id} className="panel flex flex-wrap items-center gap-3 p-4 transition-colors hover:border-primary/40">
              <div className="min-w-0 flex-1">
                <Link className="font-medium hover:text-primary" href={`/claims/${c.id}`}>“{c.canonicalText}”</Link>
                <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  {c.storyKey && <Link href={`/feed?story=${c.storyKey}`} className="hover:text-foreground">{c.storyKey.replace(/-/g, ' ')}</Link>}
                  <span>first seen <Ago date={c.firstSeen} /> · last <Ago date={c.lastSeen} /></span>
                </div>
              </div>
              <VeracityBadge v={c.veracity} />
              {c.veracitySetById && <Badge cls="bg-violet-500/15 text-violet-700 dark:text-violet-300">reviewed</Badge>}
              <Badge cls={STATUS[c.status][1]}>{STATUS[c.status][0]}</Badge>
              <Reach c={c} />
            </li>
          ))}
        </ul>
      )}
      {mode !== 'calendar' && <Pagination page={page} pageSize={size} total={total} href={(p) => urlWith('/claims', { ...sp, page: p })} />}
    </>
  );
}
