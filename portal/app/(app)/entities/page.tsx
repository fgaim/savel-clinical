import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { Loader2, ScanSearch, UserPlus, Users } from 'lucide-react';
import { actorWhere } from '@/lib/entities';
import { ActorsTable, type ActorRow } from '@/components/tables/actors-table';
import { tableParams, tableView } from '@/lib/table';
import { PageHeader, STANCE_META, timeAgo, urlWith } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { AutoRefresh } from '@/components/auto-refresh';
import { startStanceBackfill } from '@/app/actions';
import { effectiveStance, STANCES, STANCE_WINDOW_DAYS, type StanceCounts } from '@/lib/actor-stance';
import { unlabelledWhere } from '@/lib/pipeline/stance';
import { QUEUES, queue } from '@/lib/queue';
import { Toast } from '@/components/toast';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { scanPageData } from '@/lib/scan';
import { ScanView } from '@/components/scan-view';
import { ENTITY_STATUS } from '@/lib/entity-labels';
import type { Entity, Prisma } from '@/generated/prisma/client';
import { AutoForm } from '@/components/auto-form';

export default async function Entities({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string; size?: string; view?: string; merged?: string; started?: string; labelling?: string; stance?: string; error?: string; done?: string; removed?: string; sort?: string; dir?: string; bulk?: string; n?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const editor = hasRole(user.role, 'EDITOR');
  if (sp.view === 'scan' || sp.view === 'duplicates') {
    const data = await scanPageData('actors');
    return <ScanView scope="actors" issues={data.issues} subjects={data.subjects} run={data.run} editor={editor} sp={sp} back={{ label: 'Actors', href: '/entities' }} />;
  }
  const flagged = editor ? (await scanPageData('actors')).issues.length : 0;
  const where = actorWhere(sp);
  // Server-side sorting and paging (all rows, not only the visible page); most posts first by default.
  const t = tableParams(sp, ['name', 'kind', 'posts', 'status', 'added'], { id: 'posts', desc: true });
  const d = t.dir;
  const orderBy: Prisma.EntityOrderByWithRelationInput[] = t.sort?.id === 'name' ? [{ displayName: d }] : t.sort?.id === 'kind' ? [{ kind: d }, { displayName: 'asc' }] : t.sort?.id === 'status' ? [{ status: d }, { displayName: 'asc' }] : t.sort?.id === 'added' ? [{ createdAt: d }] : [{ items: { _count: d } }, { createdAt: 'desc' }];
  const [entities, total, view] = await Promise.all([
    prisma.entity.findMany({ where, include: { accounts: true, _count: { select: { items: true } } }, orderBy, take: t.size, skip: t.skip }),
    prisma.entity.count({ where }),
    tableView('actors', ['accounts']),
  ]);
  const ids = entities.map((e) => e.id);
  const byAction = ids.length ? await prisma.item.groupBy({ by: ['entityId', 'action'], where: { entityId: { in: ids } }, _count: true }) : [];
  const tally = (id: string, a: string) => byAction.find((r) => r.entityId === id && r.action === a)?._count ?? 0;
  const rows: ActorRow[] = entities.map((e) => ({
    id: e.id, name: e.displayName, affiliation: e.statedAffiliation, kind: e.kind.toLowerCase(), accounts: e.accounts.map((a) => `${a.platform}:${a.handle}`).join(', '),
    posts: e._count.items, rebut: tally(e.id, 'REBUT'), flag: tally(e.id, 'FLAG'), amplify: tally(e.id, 'AMPLIFY'),
    status: e.status, statusLabel: ENTITY_STATUS[e.status].label, statusCls: ENTITY_STATUS[e.status].cls, added: timeAgo(e.createdAt), proposed: e.status === 'PROPOSED',
    stance: stanceCell(e),
  }));
  // Posts collected before stance labels existed leave actors' records incomplete (E162).
  const admin = hasRole(user.role, 'ADMIN');
  const [unlabelled, backfill] = admin ? await Promise.all([prisma.item.count({ where: unlabelledWhere(STANCE_WINDOW_DAYS) }), queue(QUEUES.stance).getJob('stance-backfill')]) : [0, null];
  const labelling = backfill ? ['waiting', 'active', 'delayed'].includes(await backfill.getState()) : false;
  const progress = labelling ? (backfill?.progress as { done?: number; total?: number } | undefined) : undefined;
  return (
    <>
      <PageHeader title="Actors" subtitle="People, organizations, outlets and accounts posting about Eritrea, as they publicly identify themselves. Found in posts to rebut, flag or amplify, or added by editors." icon={Users} >
        {editor && <Link className="btn btn-primary" href="/entities/new"><UserPlus className="h-4 w-4" />Add actor</Link>}
        {editor && <Link className="btn" href="/entities?view=scan"><ScanSearch className="h-4 w-4" />Scan for issues{flagged ? <span className="ml-1 rounded-full bg-amber-500/20 px-1.5 text-xs tabular-nums text-amber-800 dark:text-amber-300">{flagged}</span> : null}</Link>}
      </PageHeader>
      {sp.labelling != null && <Toast>{Number(sp.labelling) ? `Labelling ${sp.labelling} older posts. You will get a notification when it is done.` : 'Every recent relevant post already has a stance.'}</Toast>}
      {admin && (labelling || unlabelled > 0) && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          {labelling
            ? <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                <AutoRefresh />
                <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Labelling the stance of older posts{progress?.total ? `: ${progress.done ?? 0} of ${progress.total}` : ''}. Actor stances update when it finishes.</span>
                {progress?.total ? <span className="h-1.5 w-40 overflow-hidden rounded-full bg-muted"><span className="block h-full bg-primary transition-all" style={{ width: `${Math.round((100 * (progress.done ?? 0)) / progress.total)}%` }} /></span> : null}
                <Link href="/admin/jobs" className="text-primary hover:underline">Background jobs</Link>
              </span>
            : <>
                <span className="min-w-0 flex-1">{unlabelled} relevant post{unlabelled === 1 ? '' : 's'} from the last {STANCE_WINDOW_DAYS} days {unlabelled === 1 ? 'was' : 'were'} collected before stance labels, so actor stances are incomplete. Labelling {unlabelled === 1 ? 'it' : 'them'} takes about {Math.ceil(unlabelled / 20)} small model call{Math.ceil(unlabelled / 20) === 1 ? '' : 's'} and changes nothing else.</span>
                <form action={startStanceBackfill}><SubmitButton className="btn btn-primary h-8" pendingText="Starting…">Label them</SubmitButton></form>
              </>}
        </div>
      )}
      {sp.bulk && <Toast>{`${sp.n} actor${sp.n === '1' ? '' : 's'} ${({ confirm: 'confirmed', remove: 'removed', restore: 'restored' } as Record<string, string>)[sp.bulk] ?? 'updated'}.`}</Toast>}
      <ActorsTable rows={rows} total={total} page={t.page} pageSize={t.size} sort={t.sort} view={view} editor={editor} removedView={sp.status === 'DISMISSED'}
        filters={{ q: sp.q, status: sp.status, stance: sp.stance }} back={urlWith('/entities', { q: sp.q, status: sp.status, stance: sp.stance, sort: sp.sort, dir: sp.dir, size: sp.size })}
        toolbar={
          <AutoForm className="flex flex-wrap gap-2" action="/entities">
            <input className="input h-9 w-56" type="search" name="q" placeholder="Search name…" defaultValue={sp.q} />
            <select className="input h-9 w-auto" name="status" defaultValue={sp.status ?? ''}>
              <option value="">Proposed + confirmed</option><option value="PROPOSED">Proposed</option><option value="CONFIRMED">Confirmed</option><option value="DISMISSED">Removed</option>
            </select>
            <select className="input h-9 w-auto" name="stance" defaultValue={sp.stance ?? ''} aria-label="Stance toward Eritrea">
              <option value="">Any stance</option>{STANCES.map((s) => <option key={s} value={s}>{STANCE_META[s].label[0].toUpperCase() + STANCE_META[s].label.slice(1)}</option>)}
            </select>
          </AutoForm>
        } />
    </>
  );
}

/** The stance cell: the label shown, and what it rests on. */
function stanceCell(e: Pick<Entity, 'stance' | 'postStance' | 'postStanceCounts' | 'stanceReason'>): ActorRow['stance'] {
  const s = effectiveStance(e);
  if (!s) return null;
  const n = Object.values((e.postStanceCounts ?? {}) as StanceCounts).reduce((a, b) => a + (b ?? 0), 0);
  const m = STANCE_META[s];
  return { label: m.label, cls: m.cls, manual: !!e.stance, title: e.stance ? `Set by an editor: ${e.stanceReason ?? ''}` : `From its last ${n} relevant posts` };
}
