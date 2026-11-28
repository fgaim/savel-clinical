import { Fragment } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MessageSquareWarning, Flag, Megaphone, ArrowRight, Undo2, ArrowBigUp, X, RotateCcw, Reply } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { voteItem, moveItem, closeItem, reopenItem, undoReview } from '@/app/actions';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { queueWhere, QUEUE_ORDER, RESPONSE_WINDOW_DAYS, type QueueView } from '@/lib/queues';
import { ItemRow } from '@/components/item-row';
import { ACTION_META, PageHeader, Empty, Pagination, pageParam, urlWith, ListSearch } from '@/components/ui';
import { ViewSwitcher, viewParam, ItemTile, TileGrid, MonthCalendar, monthParam, monthFilter, dayFilter } from '@/components/views';
import { Toast } from '@/components/toast';
import { narrativeCuration, titleOf } from '@/lib/narratives';
import { ClusterToggle, groupItemsByStory } from '@/components/item-feed-view';
import type { Action, Prisma } from '@/generated/prisma/client';

const PAGE_SIZE = 20;
const QUEUES: Record<string, { action: Action; icon: typeof Flag; next: string }> = {
  rebut: { action: 'REBUT', icon: MessageSquareWarning, next: 'Reply with the approved draft or your own sourced answer, then record it on the item. Several replies from different members help.' },
  flag: { action: 'FLAG', icon: Flag, next: 'Report the post to the platform with the evidence packet, then record it on the item. Report only what breaks the platform’s rules.' },
  amplify: { action: 'AMPLIFY', icon: Megaphone, next: 'Share or translate these accurate pieces, then record it on the item.' },
};

const STAGE_FILTERS: Record<string, { label: string; where: Prisma.ItemWhereInput }> = {
  needs_draft: { label: 'Needs draft', where: { drafts: { none: { status: { not: 'DISCARDED' } } } } },
  in_drafting: { label: 'In drafting', where: { drafts: { some: { status: 'DRAFT' } } } },
  approved: { label: 'Approved · ready to post', where: { drafts: { some: { status: 'APPROVED' } } } },
  dispatched: { label: 'Dispatched', where: { responses: { some: {} } } },
};

export default async function Queue({ params, searchParams }: { params: Promise<{ action: string }>; searchParams: Promise<{ q?: string; page?: string; view?: string; stage?: string; cluster?: string; mode?: string; month?: string; day?: string; done?: string; did?: string; to?: string; prev?: string }> }) {
  const [{ action: slug }, sp, user] = await Promise.all([params, searchParams, requireAuth()]);
  const canReview = hasRole(user.role, 'EDITOR');
  const q = QUEUES[slug];
  if (!q) notFound();
  const page = pageParam(sp.page);
  const view: QueueView = sp.view === 'closed' ? 'closed' : (sp.view === 'check' || sp.view === 'checking') && slug === 'rebut' ? sp.view : 'todo';
  const stage = view !== 'closed' && sp.stage && STAGE_FILTERS[sp.stage] ? sp.stage : undefined;
  const clusterOn = sp.cluster === '1';
  const mode = viewParam(sp.mode);
  const month = monthParam(sp.month ?? sp.day?.slice(0, 7));
  const day = dayFilter(sp.day);
  // Combine, never overwrite: the queue rules themselves use AND.
  const term = sp.q?.trim();
  const match: Prisma.ItemWhereInput | null = term ? { OR: [{ title: { contains: term, mode: 'insensitive' } }, { oneLiner: { contains: term, mode: 'insensitive' } }, { authorName: { contains: term, mode: 'insensitive' } }] } : null;
  const where: Prisma.ItemWhereInput = { AND: [queueWhere(q.action, view), ...(stage ? [STAGE_FILTERS[stage].where] : []), ...(day ? [day] : []), ...(match ? [match] : [])] };
  const size = mode === 'tiles' ? 24 : PAGE_SIZE;
  const [items, total, counts, monthItems, cur] = await Promise.all([
    mode === 'calendar' ? Promise.resolve([]) : prisma.item.findMany({ where, include: { source: { select: { name: true } }, entity: { select: { id: true, displayName: true } }, closedBy: { select: { name: true, email: true } }, votes: { where: { userId: user.id }, select: { userId: true } }, _count: { select: { comments: { where: { deletedAt: null } }, drafts: { where: { status: { not: 'DISCARDED' } } }, assignees: true, factChecks: { where: { status: 'PROPOSED' } }, votes: true, responses: true } } }, orderBy: view === 'closed' ? [{ closedAt: { sort: 'desc', nulls: 'last' } }, { occurredAt: 'desc' }] : QUEUE_ORDER, take: size, skip: (page - 1) * size }),
    prisma.item.count({ where }),
    Promise.all([prisma.item.count({ where: queueWhere(q.action, 'todo') }), q.action === 'REBUT' ? prisma.item.count({ where: queueWhere('REBUT', 'check') }) : Promise.resolve(0), q.action === 'REBUT' ? prisma.item.count({ where: queueWhere('REBUT', 'checking') }) : Promise.resolve(0), prisma.item.count({ where: queueWhere(q.action, 'closed') })]),
    mode === 'calendar' ? prisma.item.findMany({ where: { AND: [where, monthFilter(month)] }, select: { occurredAt: true, action: true, finalAction: true, title: true }, take: 5000 }) : Promise.resolve([]),
    clusterOn ? narrativeCuration() : Promise.resolve(null),
  ]);
  const meta = ACTION_META[q.action];
  const tabs: [string, string, number | null][] = q.action === 'REBUT'
    ? [['todo', 'Ready to rebut', counts[0]], ['check', 'Needs fact-check', counts[1]], ['closed', 'Closed', counts[3]]]
    : [['todo', 'Open', counts[0]], ['closed', 'Closed', counts[3]]];
  const here = `/queue/${slug}`;
  const back = urlWith(here, { view: sp.view, stage: sp.stage, cluster: sp.cluster, page: sp.page, q: sp.q });
  const doneItem = sp.done ? await prisma.item.findUnique({ where: { id: sp.done }, select: { id: true, title: true, oneLiner: true, url: true } }) : null;
  const toLabel = sp.to ? ACTION_META[sp.to as Action]?.label : null;

  // Story cluster grouping (Spec §5.1): collapse items sharing the same storyKey under the lead item.
  const groupedItems = groupItemsByStory(items, clusterOn);

  return (
    <>
      <PageHeader title={meta.label} subtitle={`${meta.desc} ${meta.who}`} icon={q.icon}>
        <ClusterToggle href={urlWith(here, { ...sp, cluster: clusterOn ? undefined : '1', page: undefined })} active={clusterOn} />
        <ViewSwitcher base={here} params={sp} view={mode} />
      </PageHeader>
      <div className="mb-3 flex flex-wrap items-center gap-1">
        {tabs.map(([v, label, n]) => (
          <Link key={v} href={urlWith(here, { mode: sp.mode, month: sp.month, cluster: sp.cluster, view: v === 'todo' ? undefined : v })} className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${view === v || (view === 'checking' && v === 'check') ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>
            {label}{n !== null && <span className="ml-1.5 tabular-nums opacity-70">{n}</span>}
          </Link>
        ))}
        <div className="ml-auto"><ListSearch action={here} q={term} placeholder="Search this queue" keep={{ view: sp.view, stage: sp.stage, cluster: sp.cluster, mode: sp.mode }} /></div>
      </div>
      {view !== 'closed' && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="muted mr-1">Stage:</span>
          <Link href={urlWith(here, { ...sp, stage: undefined, page: undefined })} className={`rounded-full px-2.5 py-0.5 transition-colors ${!stage ? 'bg-primary text-primary-foreground font-medium' : 'bg-muted text-muted-foreground hover:text-foreground'}`}>All</Link>
          {Object.entries(STAGE_FILTERS).map(([k, f]) => (
            <Link key={k} href={urlWith(here, { ...sp, stage: stage === k ? undefined : k, page: undefined })} className={`rounded-full px-2.5 py-0.5 transition-colors ${stage === k ? 'bg-primary text-primary-foreground font-medium' : 'bg-muted text-muted-foreground hover:text-foreground'}`}>
              {f.label}
            </Link>
          ))}
        </div>
      )}
      <p className="mb-3 text-xs text-muted-foreground">{view === 'closed' ? `Closed by an editor, or more than ${RESPONSE_WINDOW_DAYS} days old. Reopen one if it needs more responses.`
        : view === 'check' ? 'Claims the fact-checking agent could not settle. Its notes on each say what it found and what to look for; set the verdict on the item.'
        : view === 'checking' ? 'Waiting for the fact-checking agent, highest priority first. Each moves to Ready to rebut, out of Rebut, or to Needs fact-check if the agent cannot settle it.'
        : q.next}</p>
      {view === 'check' && counts[2] > 0 && (
        <p className="mb-3 text-xs text-muted-foreground"><Link href={urlWith(here, { view: 'checking' })} className="text-primary hover:underline">{counts[2]} more {counts[2] === 1 ? 'claim is' : 'claims are'} with the agent</Link>: {counts[2] === 1 ? 'it appears' : 'they appear'} here only if it cannot settle them.</p>
      )}
      {doneItem && (
        <Toast action={sp.prev && canReview ? (
          <form action={undoReview}>
            <input type="hidden" name="id" value={doneItem.id} /><input type="hidden" name="prev" value={sp.prev} /><input type="hidden" name="next" value={back} />
            <button className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2.5 py-1 text-xs font-semibold hover:opacity-80"><Undo2 className="h-3.5 w-3.5" />Undo</button>
          </form>
        ) : undefined}>
          <span className="font-medium">{({ ignored: 'Ignored.', closed: 'Closed as handled.', saved: 'Saved.' } as Record<string, string>)[sp.did ?? ''] ?? `Moved to ${toLabel ?? 'another queue'}.`}</span>{' '}
          <Link className="underline" href={`/items/${doneItem.id}`}>{(doneItem.title || doneItem.oneLiner || doneItem.url).slice(0, 70)}</Link>
          {sp.did === 'ignored' && <span className="block text-xs opacity-80">Nobody responded, so it is now No action and stays in the Live Feed.</span>}
          {sp.did === 'closed' && <span className="block text-xs opacity-80">It moves to Closed with its responses.</span>}
          {sp.did === 'moved' && sp.to && sp.to !== 'NO_ACTION' && <Link className="block text-xs underline opacity-80" href={`/queue/${sp.to.toLowerCase()}`}>Open {toLabel}</Link>}
        </Toast>
      )}
      {sp.day && <p className="mb-3 text-sm">Posted on <span className="font-medium">{sp.day}</span> · <Link className="text-primary hover:underline" href={urlWith(here, { ...sp, day: undefined, page: undefined })}>all dates</Link></p>}
      {mode === 'calendar' && (
        <MonthCalendar entries={monthItems.map((m) => ({ date: m.occurredAt, action: m.finalAction ?? m.action, title: m.title }))} month={month}
          monthHref={(k) => urlWith(here, { ...sp, mode: 'calendar', month: k, page: undefined })}
          dayHref={(d) => urlWith(here, { ...sp, mode: undefined, month: undefined, day: d, page: undefined })} />
      )}
      {mode === 'tiles' && items.length > 0 && <TileGrid>{items.map((it) => <ItemTile key={it.id} it={it} />)}</TileGrid>}
      {mode !== 'calendar' && !items.length && <Empty icon={q.icon}>{view === 'closed' ? 'Nothing closed yet.' : 'All clear. Nothing waiting here.'}</Empty>}
      {mode === 'list' && <ul className="space-y-3">
        {groupedItems.map(({ lead: it, siblings }) => (
          <Fragment key={it.id}>
            <ItemRow it={it} corner={view !== 'closed' && canReview ? <CloseButton it={it} back={back} /> : undefined} footer={view === 'closed'
              ? <ClosedBar it={it} current={q.action} back={back} canReview={canReview} />
              : <ActionBar it={it} current={q.action} back={back} canReview={canReview} />} />
            {siblings.length > 0 && (
              <li className="-mt-2 ml-4 rounded-b-xl border border-t-0 border-border bg-muted/30 px-4 py-2 text-xs">
                <details>
                  <summary className="disclosure font-medium text-primary">
                    +{siblings.length} more {siblings.length === 1 ? 'post' : 'posts'} in narrative “{it.storyKey && cur ? titleOf(it.storyKey, cur) : it.storyKey}”
                  </summary>
                  <ul className="mt-2 space-y-2">
                    {siblings.map((sib) => (
                      <ItemRow key={sib.id} it={sib} corner={view !== 'closed' && canReview ? <CloseButton it={sib} back={back} /> : undefined} footer={view === 'closed'
                        ? <ClosedBar it={sib} current={q.action} back={back} canReview={canReview} />
                        : <ActionBar it={sib} current={q.action} back={back} canReview={canReview} />} />
                    ))}
                  </ul>
                </details>
              </li>
            )}
          </Fragment>
        ))}
      </ul>}
      {mode !== 'calendar' && <Pagination page={page} pageSize={size} total={total} href={(p) => urlWith(here, { ...sp, page: p })} />}
    </>
  );
}

type BarItem = { id: string; votes: { userId: string }[]; _count: { votes: number; responses: number } };

/** Close, as an × at the card's top right (it needs no room in the action bar on narrow screens). */
function CloseButton({ it, back }: { it: BarItem; back: string }) {
  const n = it._count.responses;
  const title = n ? `Close: handled enough, with its ${n} ${n === 1 ? 'response' : 'responses'}` : 'Close: no response needed. It becomes No action and stays in the Live Feed.';
  return (
    <form action={closeItem}>
      <input type="hidden" name="id" value={it.id} /><input type="hidden" name="next" value={back} />
      <button className="-my-1 -mr-1.5 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" title={title} aria-label={title}><X className="h-4 w-4" /></button>
    </form>
  );
}

/**
 * The call to action on an open item. Members respond (on the item page) and the item stays
 * here for others to respond too. Editors +1 it, move it to another list, or close it: with no
 * responses Close means ignore, with responses it means handled enough.
 */
function ActionBar({ it, current, back, canReview }: { it: BarItem; current: Action; back: string; canReview: boolean }) {
  const others = (Object.keys(ACTION_META) as Action[]).filter((a) => a !== current && a !== 'NO_ACTION');
  const hidden = <><input type="hidden" name="id" value={it.id} /><input type="hidden" name="next" value={back} /></>;
  const voted = it.votes.length > 0;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {canReview && (
        <form action={voteItem}>{hidden}
          <button className={`btn h-8 ${voted ? 'border-primary/50 bg-primary/10 text-primary' : ''}`} aria-pressed={voted} title={voted ? 'You +1’d this: it needs action. Click to take it back.' : '+1: this needs action. Raises it for the team.'}>
            <ArrowBigUp className={`h-4 w-4 ${voted ? 'fill-current' : ''}`} />{it._count.votes || '+1'}
          </button>
        </form>
      )}
      {canReview && (
        <div className="ml-auto flex flex-wrap gap-1">
          {/* Two other lists at most: direct buttons, nothing to open (a menu was clipped by the card). */}
          <form action={moveItem} className="flex gap-1">
            {hidden}
            {others.map((a) => <button key={a} name="action" value={a} className="btn btn-ghost h-8 px-2 sm:px-3" title={`Move to ${ACTION_META[a].label}`}><ArrowRight className="hidden h-3.5 w-3.5 sm:inline" />{ACTION_META[a].label}</button>)}
          </form>
        </div>
      )}
      <Link href={`/items/${it.id}#responses`} className="btn btn-primary h-8"><Reply className="h-4 w-4" />{current === 'FLAG' ? 'Report' : current === 'AMPLIFY' ? 'Share' : 'Respond'}</Link>
    </div>
  );
}

function ClosedBar({ it, current, back, canReview }: { it: BarItem & { closedAt: Date | null; closedBy: { name: string | null; email: string } | null; finalAction: Action | null }; current: Action; back: string; canReview: boolean }) {
  const n = it._count.responses;
  const who = it.closedBy?.name ?? it.closedBy?.email ?? 'an editor';
  const text = !it.closedAt ? `Past the ${RESPONSE_WINDOW_DAYS}-day window${n ? ` with ${n} ${n === 1 ? 'response' : 'responses'}` : ', no responses'}.`
    : it.finalAction === 'NO_ACTION' ? `Ignored by ${who}.` : `Closed by ${who} after ${n} ${n === 1 ? 'response' : 'responses'}.`;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="mr-auto text-xs text-muted-foreground">{text}</span>
      {canReview && it.closedAt && (
        <form action={reopenItem}>
          <input type="hidden" name="id" value={it.id} /><input type="hidden" name="next" value={back} /><input type="hidden" name="action" value={current} />
          <button className="btn btn-ghost h-8" title={`Back into ${ACTION_META[current].label} for more responses`}><RotateCcw className="h-4 w-4" />Reopen</button>
        </form>
      )}
    </div>
  );
}
