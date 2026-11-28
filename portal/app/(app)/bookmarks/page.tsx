import { Fragment } from 'react';
import Link from 'next/link';
import { Bookmark } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { toggleBookmark } from '@/app/actions';
import { ItemRow } from '@/components/item-row';
import { PageHeader, Empty, Pagination, pageParam, urlWith } from '@/components/ui';
import { ViewSwitcher, viewParam, ItemTile, TileGrid, MonthCalendar, monthParam, monthFilter, dayFilter } from '@/components/views';
import { narrativeCuration, titleOf } from '@/lib/narratives';
import { ClusterToggle, groupItemsByStory, ItemFilterBar } from '@/components/item-feed-view';
import type { Action, Prisma } from '@/generated/prisma/client';

const PAGE_SIZE = 25;

export default async function BookmarksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const page = pageParam(sp.page);
  const mode = viewParam(sp.mode);
  const month = monthParam(sp.month ?? sp.day?.slice(0, 7));

  const andClauses: Prisma.ItemWhereInput[] = [{ bookmarks: { some: { userId: user.id } } }];
  const day = dayFilter(sp.day);
  if (day) andClauses.push(day);
  if (sp.action) {
    const act = sp.action as Action;
    andClauses.push({ OR: [{ finalAction: act }, { finalAction: null, action: act }] });
  }
  if (sp.platform) andClauses.push({ platform: sp.platform });
  if (sp.story) andClauses.push({ storyKey: sp.story });
  if (sp.lang) andClauses.push({ lang: sp.lang });
  if (sp.q) {
    andClauses.push({
      OR: [
        { title: { contains: sp.q, mode: 'insensitive' } },
        { text: { contains: sp.q, mode: 'insensitive' } },
        { oneLiner: { contains: sp.q, mode: 'insensitive' } },
        { authorHandle: { contains: sp.q, mode: 'insensitive' } },
      ],
    });
  }
  const where: Prisma.ItemWhereInput = { AND: andClauses };
  const orderBy: Prisma.ItemOrderByWithRelationInput[] = sp.sort === 'score' ? [{ score: 'desc' }] : [{ occurredAt: 'desc' }];
  const size = mode === 'tiles' ? 24 : PAGE_SIZE;
  const clusterOn = sp.cluster === '1';

  const baseBookmarkWhere: Prisma.ItemWhereInput = { bookmarks: { some: { userId: user.id } } };
  const [items, total, platforms, monthItems, cur] = await Promise.all([
    mode === 'calendar'
      ? Promise.resolve([])
      : prisma.item.findMany({
          where,
          include: { source: { select: { name: true } }, entity: { select: { id: true, displayName: true } } },
          orderBy,
          take: size,
          skip: (page - 1) * size,
        }),
    prisma.item.count({ where }),
    prisma.item.groupBy({ where: baseBookmarkWhere, by: ['platform'], _count: true, orderBy: { _count: { platform: 'desc' } } }),
    mode === 'calendar'
      ? prisma.item.findMany({
          where: { AND: [where, monthFilter(month)] },
          select: { occurredAt: true, action: true, finalAction: true, title: true },
          orderBy: { score: 'desc' },
          take: 5000,
        })
      : Promise.resolve([]),
    clusterOn || sp.story ? narrativeCuration() : Promise.resolve(null),
  ]);

  const link = (patch: Record<string, string | number | undefined>) => urlWith('/bookmarks', { ...sp, page: undefined, ...patch });
  const back = urlWith('/bookmarks', sp);
  const tabs: [string, string | undefined][] = [
    ['All saved', undefined],
    ['Rebut', 'REBUT'],
    ['Flag', 'FLAG'],
    ['Amplify', 'AMPLIFY'],
    ['No action', 'NO_ACTION'],
  ];
  const groupedItems = groupItemsByStory(items, clusterOn);
  const hasFilters = Boolean(sp.q || sp.platform || sp.lang || sp.sort || sp.story);

  const bookmarkAction = (itemId: string) => (
    <form action={toggleBookmark}>
      <input type="hidden" name="id" value={itemId} />
      <input type="hidden" name="next" value={back} />
      <button
        type="submit"
        className="btn h-8 px-2 text-primary hover:text-muted-foreground"
        aria-label="Remove bookmark"
        title="Remove from Bookmarks"
      >
        <Bookmark className="h-4 w-4 fill-current" />
      </button>
    </form>
  );

  return (
    <>
      <PageHeader title="Bookmarks" subtitle="Posts you saved to return to later. Only you see your bookmarks." icon={Bookmark}>
        <ClusterToggle href={link({ cluster: clusterOn ? undefined : '1' })} active={clusterOn} />
        <ViewSwitcher base="/bookmarks" params={sp} view={mode} />
      </PageHeader>

      <div className="mb-3 flex flex-wrap gap-1">
        {tabs.map(([label, act]) => {
          const on = (act ?? '') === (sp.action ?? '');
          return (
            <Link
              key={label}
              href={link({ action: act })}
              className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${on ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}
            >
              {label}
            </Link>
          );
        })}
      </div>

      <ItemFilterBar
        action="/bookmarks"
        q={sp.q}
        platform={sp.platform}
        platforms={platforms}
        lang={sp.lang}
        sort={sp.sort}
        sortOptions={[
          ['', 'Newest'],
          ['score', 'Priority'],
        ]}
        hiddenInputs={{ mode: sp.mode, cluster: sp.cluster, action: sp.action }}
        clearHref={hasFilters ? link({ q: undefined, platform: undefined, lang: undefined, sort: undefined, story: undefined }) : null}
      />

      {sp.story && (
        <p className="mb-3 text-sm">
          Narrative: <Link className="font-medium hover:underline" href={`/narratives/${sp.story}`}>{cur ? titleOf(sp.story, cur) : sp.story}</Link> ·{' '}
          <Link className="text-primary hover:underline" href="/bookmarks">all bookmarks</Link>
        </p>
      )}
      {sp.day && (
        <p className="mb-3 text-sm">
          Posted on <span className="font-medium">{sp.day}</span> ·{' '}
          <Link className="text-primary hover:underline" href={urlWith('/bookmarks', { ...sp, day: undefined, page: undefined })}>all dates</Link> ·{' '}
          <Link className="text-primary hover:underline" href={urlWith('/bookmarks', { ...sp, day: undefined, mode: 'calendar', month: sp.day.slice(0, 7), page: undefined })}>back to calendar</Link>
        </p>
      )}

      {mode === 'calendar' ? (
        <MonthCalendar
          entries={monthItems.map((m) => ({ date: m.occurredAt, action: m.finalAction ?? m.action, title: m.title }))}
          month={month}
          monthHref={(k) => urlWith('/bookmarks', { ...sp, mode: 'calendar', month: k, day: undefined, page: undefined })}
          dayHref={(d) => urlWith('/bookmarks', { ...sp, mode: undefined, month: undefined, day: d, page: undefined })}
        />
      ) : items.length ? (
        mode === 'tiles' ? (
          <TileGrid>{items.map((it) => <ItemTile key={it.id} it={it} />)}</TileGrid>
        ) : (
          <ul className="space-y-3">
            {groupedItems.map(({ lead: it, siblings }) => (
              <Fragment key={it.id}>
                <ItemRow it={it} corner={bookmarkAction(it.id)} />
                {siblings.length > 0 && (
                  <li className="-mt-2 ml-4 rounded-b-xl border border-t-0 border-border bg-muted/30 px-4 py-2 text-xs">
                    <details>
                      <summary className="disclosure font-medium text-primary">
                        +{siblings.length} more {siblings.length === 1 ? 'post' : 'posts'} in narrative “{it.storyKey && cur ? titleOf(it.storyKey, cur) : it.storyKey}”
                      </summary>
                      <ul className="mt-2 space-y-2">
                        {siblings.map((sib) => (
                          <ItemRow key={sib.id} it={sib} corner={bookmarkAction(sib.id)} />
                        ))}
                      </ul>
                    </details>
                  </li>
                )}
              </Fragment>
            ))}
          </ul>
        )
      ) : (
        <Empty icon={Bookmark}>
          No bookmarked posts yet. Click the bookmark icon at the top right of any post to save it here.
        </Empty>
      )}
      {mode !== 'calendar' && <Pagination page={page} pageSize={size} total={total} href={(p) => urlWith('/bookmarks', { ...sp, page: p })} />}
    </>
  );
}
