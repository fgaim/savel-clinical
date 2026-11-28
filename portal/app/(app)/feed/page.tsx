import { Fragment } from 'react';
import Link from 'next/link';
import { ClipboardPlus, Rss } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { ItemRow } from '@/components/item-row';
import { PageHeader, Empty, Pagination, pageParam, urlWith, STANCE_META } from '@/components/ui';
import { ViewSwitcher, viewParam, ItemTile, TileGrid, MonthCalendar, monthParam, monthFilter, dayFilter } from '@/components/views';
import { narrativeCuration, titleOf } from '@/lib/narratives';
import type { Prisma, Stance } from '@/generated/prisma/client';
import { ClusterToggle, groupItemsByStory, ItemFilterBar } from '@/components/item-feed-view';

const PAGE_SIZE = 25;

export default async function Feed({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const page = pageParam(sp.page);
  const mode = viewParam(sp.mode);
  const month = monthParam(sp.month ?? sp.day?.slice(0, 7));
  const where: Prisma.ItemWhereInput = {};
  const day = dayFilter(sp.day);
  if (day) where.AND = [day];
  if (sp.platform) where.platform = sp.platform;
  if (sp.action) where.action = sp.action as Prisma.ItemWhereInput['action'];
  if (sp.min) where.relevance = { gte: Number(sp.min) };
  else if (!sp.all) where.relevance = { gte: 4 }; // relevant by default; "all" shows everything collected
  if (sp.story) where.storyKey = sp.story;
  if (sp.source) where.sourceId = sp.source;
  if (sp.entity) where.entityId = sp.entity;
  if (sp.lang) where.lang = sp.lang;
  if (sp.stance && sp.stance in STANCE_META) where.stance = sp.stance as Stance;
  if (sp.q) where.OR = [{ title: { contains: sp.q, mode: 'insensitive' } }, { text: { contains: sp.q, mode: 'insensitive' } }, { oneLiner: { contains: sp.q, mode: 'insensitive' } }, { authorHandle: { contains: sp.q, mode: 'insensitive' } }];
  const orderBy: Prisma.ItemOrderByWithRelationInput[] = sp.sort === 'score' ? [{ score: 'desc' }] : [{ occurredAt: 'desc' }];
  const size = mode === 'tiles' ? 24 : PAGE_SIZE;
  const clusterOn = sp.cluster === '1';
  const [items, total, platforms, monthItems, cur] = await Promise.all([
    mode === 'calendar' ? Promise.resolve([]) : prisma.item.findMany({ where, include: { source: { select: { name: true } }, entity: { select: { id: true, displayName: true } } }, orderBy, take: size, skip: (page - 1) * size }),
    prisma.item.count({ where }),
    prisma.item.groupBy({ by: ['platform'], _count: true, orderBy: { _count: { platform: 'desc' } } }),
    mode === 'calendar' ? prisma.item.findMany({ where: { AND: [where, monthFilter(month)] }, select: { occurredAt: true, action: true, finalAction: true, title: true }, orderBy: { score: 'desc' }, take: 5000 }) : Promise.resolve([]),
    clusterOn || sp.story ? narrativeCuration() : Promise.resolve(null),
  ]);
  const [source, actor] = await Promise.all([
    sp.source ? prisma.source.findUnique({ where: { id: sp.source }, select: { name: true } }) : null,
    sp.entity ? prisma.entity.findUnique({ where: { id: sp.entity }, select: { displayName: true } }) : null,
  ]);
  const link = (patch: Record<string, string | number | undefined>) => urlWith('/feed', { ...sp, page: undefined, ...patch });
  const tabs: [string, Record<string, string | undefined>][] = [['Relevant', { all: undefined, action: undefined }], ['Needs action', { action: 'REBUT', all: undefined }], ['Everything collected', { all: '1', action: undefined, min: undefined }]];
  const groupedItems = groupItemsByStory(items, clusterOn);
  const hasFilters = Boolean(sp.q || sp.platform || sp.lang || sp.stance || sp.sort || sp.story || sp.source || sp.entity);

  return (
    <>
      <PageHeader title="Live Feed" subtitle="Everything collected about Eritrea, newest first. The agents have identified posts to Rebut, Flag and Amplify." icon={Rss}>
        <ClusterToggle href={link({ cluster: clusterOn ? undefined : '1' })} active={clusterOn} />
        <ViewSwitcher base="/feed" params={sp} view={mode} />
        <Link className="btn btn-primary" href="/capture"><ClipboardPlus className="h-4 w-4" />Add a post</Link>
      </PageHeader>
      <div className="mb-3 flex flex-wrap gap-1">
        {tabs.map(([label, patch]) => {
          const on = (patch.all ?? '') === (sp.all ?? '') && (patch.action ?? '') === (sp.action ?? '');
          return <Link key={label} href={link(patch)} className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${on ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{label}</Link>;
        })}
      </div>
      <ItemFilterBar
        action="/feed"
        q={sp.q}
        platform={sp.platform}
        platforms={platforms}
        lang={sp.lang}
        stance={sp.stance}
        stanceFilter
        sort={sp.sort}
        sortOptions={[['', 'Newest'], ['score', 'Priority']]}
        hiddenInputs={{ all: sp.all ? '1' : undefined, mode: sp.mode, cluster: sp.cluster, action: sp.action, source: sp.source, entity: sp.entity }}
        clearHref={hasFilters ? link({ q: undefined, platform: undefined, lang: undefined, stance: undefined, sort: undefined, story: undefined, source: undefined, entity: undefined }) : null}
      />
      {sp.story && <p className="mb-3 text-sm">Narrative: <Link className="font-medium hover:underline" href={`/narratives/${sp.story}`}>{cur ? titleOf(sp.story, cur) : sp.story}</Link> · <Link className="text-primary hover:underline" href="/feed">all posts</Link></p>}
      {sp.entity && <p className="mb-3 text-sm">Actor: <Link className="font-medium hover:underline" href={`/entities/${sp.entity}`}>{actor?.displayName ?? sp.entity}</Link> · <Link className="text-primary hover:underline" href={link({ entity: undefined })}>all actors</Link></p>}
      {sp.source && <p className="mb-3 text-sm">Source: <span className="font-medium">{source?.name ?? sp.source}</span> · <Link className="text-primary hover:underline" href={link({ source: undefined })}>all sources</Link></p>}
      {sp.day && <p className="mb-3 text-sm">Posted on <span className="font-medium">{sp.day}</span> · <Link className="text-primary hover:underline" href={urlWith('/feed', { ...sp, day: undefined, page: undefined })}>all dates</Link> · <Link className="text-primary hover:underline" href={urlWith('/feed', { ...sp, day: undefined, mode: 'calendar', month: sp.day.slice(0, 7), page: undefined })}>back to calendar</Link></p>}
      {mode === 'calendar' ? (
        <MonthCalendar
          entries={monthItems.map((m) => ({ date: m.occurredAt, action: m.finalAction ?? m.action, title: m.title }))}
          month={month}
          monthHref={(k) => urlWith('/feed', { ...sp, mode: 'calendar', month: k, day: undefined, page: undefined })}
          dayHref={(d) => urlWith('/feed', { ...sp, mode: undefined, month: undefined, day: d, page: undefined })}
        />
      ) : items.length ? (
        mode === 'tiles' ? <TileGrid>{items.map((it) => <ItemTile key={it.id} it={it} />)}</TileGrid> : (
          <ul className="space-y-3">
            {groupedItems.map(({ lead: it, siblings }) => (
              <Fragment key={it.id}>
                <ItemRow it={it} />
                {siblings.length > 0 && (
                  <li className="-mt-2 ml-4 rounded-b-xl border border-t-0 border-border bg-muted/30 px-4 py-2 text-xs">
                    <details>
                      <summary className="disclosure font-medium text-primary">
                        +{siblings.length} more {siblings.length === 1 ? 'post' : 'posts'} in narrative “{it.storyKey && cur ? titleOf(it.storyKey, cur) : it.storyKey}”
                      </summary>
                      <ul className="mt-2 space-y-2">
                        {siblings.map((sib) => <ItemRow key={sib.id} it={sib} />)}
                      </ul>
                    </details>
                  </li>
                )}
              </Fragment>
            ))}
          </ul>
        )
      ) : <Empty icon={Rss}>No items match these filters.</Empty>}
      {mode !== 'calendar' && <Pagination page={page} pageSize={size} total={total} href={(p) => urlWith('/feed', { ...sp, page: p })} />}
    </>
  );
}
