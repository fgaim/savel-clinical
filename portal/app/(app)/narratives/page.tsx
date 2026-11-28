import Link from 'next/link';
import { computeRadar, filterRadar, type RadarRow, type Trend } from '@/lib/pipeline/radar';
import { TrendingUp } from 'lucide-react';
import { Badge, PageHeader, Empty, Pagination, pageParam, urlWith, ListSearch, timeAgo } from '@/components/ui';
import { ScanSearch, X } from 'lucide-react';
import { scanPageData } from '@/lib/scan';
import { ScanView } from '@/components/scan-view';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { setNarrativeStatus, bulkNarratives } from '@/app/actions';
import { BulkTable, BulkBox, BulkAllBox } from '@/components/bulk';
import { NarrativesTable, type NarrativeRow } from '@/components/tables/narratives-table';
import { tableParams, tableView } from '@/lib/table';
import { Toast } from '@/components/toast';
import { storyTitle } from '@/lib/story';
import { Ago } from '@/components/when';

const PAGE_SIZE = 25;

const TREND_CLS: Record<Trend, string> = {
  new: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  rising: 'bg-red-500/15 text-red-700 dark:text-red-300',
  steady: 'bg-zinc-500/15',
  fading: 'bg-sky-500/10 muted',
};


/** Stories (items sharing a story key) week by week, so the team sees which narratives are growing. */
export default async function Narratives({ searchParams }: { searchParams: Promise<{ trend?: string; q?: string; page?: string; size?: string; view?: string; started?: string; error?: string; done?: string; removed?: string; sort?: string; dir?: string; bulk?: string; n?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const editor = hasRole(user.role, 'EDITOR');
  const q = sp.q?.trim().toLowerCase();
  const [all, hiddenRows] = await Promise.all([computeRadar(8), prisma.narrative.findMany({ where: { status: 'NOT_NARRATIVE' }, orderBy: { updatedAt: 'desc' }, include: { updatedBy: { select: { name: true, email: true } } } })]);
  if (sp.trend === 'hidden') return <Hidden rows={hiddenRows} editor={editor} sp={sp} />;
  const scan = editor ? await scanPageData('narratives') : null;
  if (sp.view === 'scan' && scan) return <ScanView scope="narratives" issues={scan.issues} subjects={scan.subjects} run={scan.run} editor={editor} sp={sp} back={{ label: 'Narratives', href: '/narratives' }} />;
  const matching = filterRadar(all, { q });
  // Sortable columns (computed rows, sorted in memory across all pages); this week's posts by default.
  const TREND_ORDER: Record<Trend, number> = { rising: 0, new: 1, steady: 2, fading: 3 };
  const key: Record<string, (r: RadarRow) => number | string> = {
    title: (r) => r.title.toLowerCase(), trend: (r) => TREND_ORDER[r.trend], h48: (r) => r.last48h, week: (r) => r.weekly.at(-1) ?? 0,
    sources: (r) => r.reach.sources, need: (r) => r.actioned,
  };
  const t = tableParams(sp, Object.keys(key), { id: 'week', desc: true });
  const filtered = filterRadar(all, { q, trend: sp.trend });
  if (t.explicit && t.sort) { const by = key[t.sort.id]; const dir = t.sort.desc ? -1 : 1; filtered.sort((a, b) => (by(a) < by(b) ? -dir : by(a) > by(b) ? dir : 0)); }
  const listUrl = urlWith('/narratives', { q: sp.q, trend: sp.trend, sort: sp.sort, dir: sp.dir, size: sp.size });
  const view = await tableView('narratives');
  const rows: NarrativeRow[] = filtered.slice(t.skip, t.skip + t.size).map((r) => ({
    key: r.storyKey, title: r.title, trend: r.trend, trendCls: TREND_CLS[r.trend], weekly: r.weekly, h48: r.last48h, week: r.weekly.at(-1) ?? 0,
    srcNow: r.sources, srcAll: r.reach.sources, need: r.actioned,
    root: r.root ? { id: r.root.id, title: r.root.title, line: `First seen ${timeAgo(r.root.at)}${r.root.by ? ` · ${r.root.by}` : ''}` } : null,
    views: r.reach.views > 0 ? `${Intl.NumberFormat('en', { notation: 'compact' }).format(r.reach.views)} views reported` : null,
  }));
  const n = (t: Trend) => matching.filter((r) => r.trend === t).length;
  return (
    <>
      <PageHeader title="Narratives" subtitle="The stories being told, week by week over the last eight weeks: where each started, how far it has spread and how fast it is moving now. Rising and new narratives are where a response matters most." icon={TrendingUp} >
        {scan && <Link className="btn" href="/narratives?view=scan"><ScanSearch className="h-4 w-4" />Scan for issues{scan.issues.length ? <span className="ml-1 rounded-full bg-amber-500/20 px-1.5 text-xs tabular-nums text-amber-800 dark:text-amber-300">{scan.issues.length}</span> : null}</Link>}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-1">
        <Link className={`rounded-lg px-3 py-1.5 text-sm ${!sp.trend ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`} href={urlWith('/narratives', { q: sp.q })}>All <span className="tabular-nums opacity-70">{matching.length}</span></Link>
        {(['rising', 'new', 'steady', 'fading'] as Trend[]).map((t) => <Link key={t} className={`rounded-lg px-3 py-1.5 text-sm capitalize ${sp.trend === t ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`} href={urlWith('/narratives', { q: sp.q, trend: t })}>{t} <span className="tabular-nums opacity-70">{n(t)}</span></Link>)}
        {hiddenRows.length > 0 && <Link className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted" href="/narratives?trend=hidden" title="Keys an editor removed as not narratives">Removed <span className="tabular-nums opacity-70">{hiddenRows.length}</span></Link>}
      </div>
      {sp.bulk && <Toast>{sp.bulk === 'merge' && sp.n === '0' ? 'Select at least two narratives to merge.' : `${sp.n} narrative${sp.n === '1' ? '' : 's'} ${sp.bulk === 'remove' ? 'removed' : 'restored'}.`}</Toast>}
      <NarrativesTable rows={rows} total={filtered.length} page={t.page} pageSize={t.size} sort={t.sort} view={view} editor={editor} filters={{ q: sp.q, trend: sp.trend }} back={listUrl}
        toolbar={<ListSearch action="/narratives" q={sp.q} placeholder="Search narratives" keep={{ trend: sp.trend }} />} />
    </>
  );
}

/** Keys editors removed as not narratives: off the radar and the briefs, with a way back. */
function Hidden({ rows, editor, sp }: { rows: { key: string; title: string | null; updatedAt: Date; updatedBy: { name: string | null; email: string } | null }[]; editor: boolean; sp: { bulk?: string; n?: string } }) {
  return (
    <>
      <PageHeader crumbs={[{ label: 'Narratives', href: '/narratives' }, { label: 'Removed' }]} title="Removed narratives" subtitle="Story keys the model gave posts that are not narratives (a newspaper's daily edition, a programme episode). They stay off the radar and the briefs; later posts under these keys too." icon={TrendingUp} />
      {sp.bulk && <Toast>{`${sp.n} narrative${sp.n === '1' ? '' : 's'} restored.`}</Toast>}
      {!rows.length ? <Empty>Nothing removed.</Empty> : (
        <BulkTable id="bulk-removed" action={bulkNarratives} total={rows.length} filters={{}} back="/narratives?trend=hidden" actions={editor ? [{ op: 'restore', label: 'Restore' }] : []}>
          {editor && <label className="mb-2 flex items-center gap-2 px-3 text-xs text-muted-foreground"><BulkAllBox id="bulk-removed" />Select all</label>}
          <ul className="panel divide-y divide-border text-sm">
            {rows.map((r) => (
              <li key={r.key} className="flex flex-wrap items-center gap-3 p-3">
                {editor && <BulkBox id="bulk-removed" value={r.key} label={`Select ${r.title ?? storyTitle(r.key)}`} />}
                <div className="min-w-0 flex-1"><Link className="font-medium hover:underline" href={`/narratives/${r.key}`}>{r.title ?? storyTitle(r.key)}</Link><div className="muted text-xs">Removed <Ago date={r.updatedAt} />{r.updatedBy ? ` by ${r.updatedBy.name || r.updatedBy.email}` : ''}</div></div>
                {editor && (
                  <form action={setNarrativeStatus}>
                    <input type="hidden" name="key" value={r.key} /><input type="hidden" name="status" value="ACTIVE" /><input type="hidden" name="back" value="/narratives?trend=hidden" />
                    <button className="btn h-8 text-xs">Restore</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </BulkTable>
      )}
    </>
  );
}
