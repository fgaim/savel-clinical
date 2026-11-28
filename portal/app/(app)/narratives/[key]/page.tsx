import Link from 'next/link';
import { notFound } from 'next/navigation';
import { GitMerge, TrendingUp } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { mergeNarrative, renameNarrative, setNarrativeStatus } from '@/app/actions';
import { ItemRow } from '@/components/item-row';
import { Toast } from '@/components/toast';
import { Badge, PageHeader, Stat } from '@/components/ui';
import { AskWarsay } from '@/components/chat/ask-warsay';
import { keySimilarity, narrativeCuration, titleOf } from '@/lib/narratives';
import { Ago } from '@/components/when';
import { GraphOnDemand } from '@/components/graph/graph-on-demand';

const KEY = /^[a-z0-9-]{1,80}$/;

/** One narrative (E151): its posts, and what editors can do about it: rename, merge, or say it is not a narrative. */
export default async function NarrativePage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ saved?: string; merged?: string; find?: string }> }) {
  const [{ key }, sp, user] = await Promise.all([params, searchParams, requireAuth()]);
  if (!KEY.test(key)) notFound();
  const editor = hasRole(user.role, 'EDITOR');
  const [row, total, first, items, cur] = await Promise.all([
    prisma.narrative.findUnique({ where: { key } }),
    prisma.item.count({ where: { storyKey: key } }),
    prisma.item.findFirst({ where: { storyKey: key }, orderBy: { occurredAt: 'asc' }, select: { id: true, title: true, occurredAt: true, authorName: true } }),
    prisma.item.findMany({ where: { storyKey: key }, orderBy: { occurredAt: 'desc' }, take: 10, include: { source: { select: { name: true } }, entity: { select: { id: true, displayName: true } } } }),
    narrativeCuration(),
  ]);
  if (!row && !total) notFound();
  const title = titleOf(key, cur);
  const hidden = row?.status === 'NOT_NARRATIVE';

  // Merge candidates: keys with posts in the last eight weeks that share distinctive words, and a search.
  const recent = editor ? await prisma.item.groupBy({ by: ['storyKey'], where: { storyKey: { not: null }, occurredAt: { gte: new Date(Date.now() - 56 * 86_400_000) } }, _count: true }) : [];
  const similar = recent
    .filter((r) => r.storyKey && r.storyKey !== key && !cur.hidden.has(r.storyKey))
    .map((r) => ({ key: r.storyKey!, n: r._count, sim: keySimilarity(key, r.storyKey!) }))
    .filter((r) => r.sim >= 0.33)
    .sort((a, b) => b.sim - a.sim || b.n - a.n)
    .slice(0, 6);
  const words = (sp.find ?? '').toLowerCase().split(/[\s-]+/).filter((w) => w.length >= 2).slice(0, 4);
  const found = editor && words.length
    ? (await prisma.item.groupBy({ by: ['storyKey'], where: { AND: [{ storyKey: { not: key } }, ...words.map((w) => ({ storyKey: { contains: w } }))] }, _count: true, orderBy: { _count: { storyKey: 'desc' } }, take: 10 })).filter((r) => r.storyKey)
    : [];
  const pill = (k: string, n: number) => <span><Link className="underline" href={`/narratives/${k}`}>{titleOf(k, cur)}</Link> <span className="muted text-xs">{n} post{n === 1 ? '' : 's'}</span></span>;

  return (
    <>
      <PageHeader crumbs={[{ label: 'Narratives', href: '/narratives' }, { label: title }]} title={title} subtitle={<>{total} post{total === 1 ? '' : 's'}{first && <> · first seen <Ago date={first.occurredAt} />{first.authorName ? ` (${first.authorName})` : ''}</>}</>} icon={TrendingUp}>
        {hidden && <Badge cls="bg-zinc-500/15 muted">removed</Badge>}
        <AskWarsay kind="narrative" id={key} label={title} />
        <Link className="btn" href={`/feed?story=${key}`}>All posts in the Live Feed</Link>
        {editor && (
          <form action={setNarrativeStatus}>
            <input type="hidden" name="key" value={key} /><input type="hidden" name="status" value={hidden ? 'ACTIVE' : 'NOT_NARRATIVE'} />
            <button className="btn" title={hidden ? 'Put it back on the radar and in the briefs' : 'Remove: not a narrative (e.g. a newspaper’s daily edition). Off the radar and the briefs; its posts are kept'}>{hidden ? 'Restore' : 'Remove'}</button>
          </form>
        )}
      </PageHeader>
      {sp.saved && <Toast>Saved.</Toast>}
      {sp.merged && <Toast>{`“${titleOf(sp.merged, cur)}” was merged into this narrative.`}</Toast>}
      {row?.mergedInto && <p className="mb-4 rounded-lg bg-muted/60 px-3 py-2 text-sm">Merged into <Link className="font-medium underline" href={`/narratives/${row.mergedInto}`}>{titleOf(row.mergedInto, cur)}</Link>: new posts under this key are filed there.</p>}
      {hidden && <p className="mb-4 rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">Removed as not a narrative: it stays off the radar and the briefs, and so do later posts under this key. The posts themselves are unchanged.</p>}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2">
          <div className="mb-4 grid grid-cols-2 gap-3"><Stat label="Posts" value={total} /><Stat label="Need a response" value={items.filter((i) => { const a = i.finalAction ?? i.action; return a && a !== 'NO_ACTION'; }).length} /></div>
          <div className="mb-6"><GraphOnDemand title="Actors and claims in this narrative" focus={{ focusNarrative: key }} /></div>
          <h2 className="mb-3 font-semibold">Latest posts</h2>
          <ul className="space-y-3">{items.map((it) => <ItemRow key={it.id} it={it} />)}</ul>
          {total > items.length && <Link className="mt-3 inline-block text-sm text-primary hover:underline" href={`/feed?story=${key}`}>All {total} posts in the Live Feed</Link>}
        </section>
        {editor && (
          <aside className="space-y-4">
            <form action={renameNarrative} className="panel space-y-2 p-4">
              <h2 className="font-semibold">Title</h2>
              <p className="muted text-xs">How the team and the briefs name it. Leave empty to use the model&apos;s key.</p>
              <input type="hidden" name="key" value={key} />
              <input className="input" name="title" maxLength={120} defaultValue={row?.title ?? ''} placeholder={titleOf(key)} />
              <p className="muted text-xs">Key: <code>{key}</code></p>
              <button className="btn btn-primary">Save</button>
            </form>
            {!row?.mergedInto && (
              <div className="panel space-y-3 p-4 text-sm">
                <h2 className="flex items-center gap-1.5 font-semibold"><GitMerge className="h-4 w-4" />Merge</h2>
                {similar.length > 0 && (
                  <ul className="space-y-2">
                    {similar.map((c) => (
                      <li key={c.key} className="rounded-md bg-[var(--panel-2)] p-2">
                        <div>{pill(c.key, c.n)}</div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          <form action={mergeNarrative}><input type="hidden" name="source" value={c.key} /><input type="hidden" name="target" value={key} /><button className="btn h-7 text-xs">Merge it into this one</button></form>
                          <form action={mergeNarrative}><input type="hidden" name="source" value={key} /><input type="hidden" name="target" value={c.key} /><button className="btn btn-ghost h-7 text-xs">Merge this into it</button></form>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <form action={`/narratives/${key}`} className="flex gap-2">
                  <input className="input h-9" name="find" placeholder="Find another narrative to merge in…" defaultValue={sp.find ?? ''} />
                  <button className="btn h-9">Find</button>
                </form>
                {sp.find && !found.length && <p className="muted text-xs">No other narrative matches.</p>}
                {found.length > 0 && (
                  <ul className="space-y-1">
                    {found.map((f) => (
                      <li key={f.storyKey} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate">{pill(f.storyKey!, f._count)}</span>
                        <form action={mergeNarrative}><input type="hidden" name="source" value={f.storyKey!} /><input type="hidden" name="target" value={key} /><button className="btn h-7 text-xs">Merge in</button></form>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="muted text-xs">Merging moves the other narrative&apos;s posts here, and later posts under its key are filed here too. Every merge is in the audit log.</p>
              </div>
            )}
          </aside>
        )}
      </div>
    </>
  );
}
