/**
 * Background jobs at a glance (E164): every BullMQ queue's waiting, running, scheduled and failed
 * jobs, what each job is about in plain words, its progress, and a retry for failures.
 *
 * Self-contained on purpose (only the queue registry and a lookup for names), so the same page
 * can be lifted into savel-core: swap QUEUE_INFO and describe() for that app's queues.
 */
import type { Job } from 'bullmq';
import { prisma } from '@/lib/prisma';
import { QUEUES, queue } from '@/lib/queue';
import { SCHEDULES } from '@/lib/schedules';

export type QueueKey = keyof typeof QUEUES;

/** What each queue does, for people who never saw the code. */
export const QUEUE_INFO: Record<QueueKey, { label: string; what: string }> = {
  scheduler: { label: 'Schedules', what: 'Starts recurring work: collecting, network analysis, briefs.' },
  collect: { label: 'Collecting', what: 'Fetches new posts from one source.' },
  triage: { label: 'Triage', what: 'Labels new posts and routes them to Rebut, Flag or Amplify.' },
  factCheck: { label: 'Fact-checks', what: 'Checks a post’s claims against the evidence.' },
  draft: { label: 'Drafts', what: 'Writes a rebuttal, reply, report or translation.' },
  draftVerify: { label: 'Draft checks', what: 'Checks an edited draft against its sources.' },
  snapshot: { label: 'Archiving', what: 'Saves a copy of a post’s page as evidence.' },
  fullText: { label: 'Full text', what: 'Reads the whole post from its page when collection held only a snippet.' },
  kb: { label: 'Knowledge base', what: 'Reads documents into the knowledge base.' },
  brief: { label: 'Briefs', what: 'Writes situation briefs.' },
  community: { label: 'Brief emails', what: 'Sends the daily brief (after the editing window), the approved weekly rollup and invitations.' },
  bootstrap: { label: 'Bootstrap', what: 'Collects a past period for a new source.' },
  scan: { label: 'Scans', what: 'AI check for wrong or duplicate actors and narratives.' },
  stance: { label: 'Stance labels', what: 'Labels the stance of older posts.' },
  speech: { label: 'Audio', what: 'Records briefs, articles and draft responses read aloud, and deletes recordings of text they no longer have.' },
  eval: { label: 'Evaluation', what: 'Runs the triage evaluation and its release gates.' },
};

export type JobRow = {
  queue: QueueKey; id: string; what: string; href?: string; state: 'active' | 'waiting' | 'delayed' | 'failed';
  progress: { done: number; total: number } | null; at: number | null; runAt: number | null; attempts: number; error?: string;
};
export type QueueRow = { key: QueueKey; label: string; what: string; active: number; waiting: number; delayed: number; failed: number; completed: number; paused: boolean };

const SHOW = 15;

/** Every queue's counts, the jobs running or waiting now, and recent failures. */
export async function jobsOverview(): Promise<{ queues: QueueRow[]; running: JobRow[]; waiting: JobRow[]; failed: JobRow[] }> {
  const keys = Object.keys(QUEUES) as QueueKey[];
  const per = await Promise.all(keys.map(async (key) => {
    const q = queue(QUEUES[key]);
    const [counts, paused, active, waiting, delayed, failed] = await Promise.all([
      q.getJobCounts('active', 'waiting', 'prioritized', 'delayed', 'failed', 'completed'),
      q.isPaused(),
      q.getActive(0, SHOW - 1),
      q.getWaiting(0, SHOW - 1),
      q.getDelayed(0, SHOW - 1),
      q.getFailed(0, SHOW - 1),
    ]);
    const row: QueueRow = { key, ...QUEUE_INFO[key], active: counts.active, waiting: counts.waiting + counts.prioritized, delayed: counts.delayed, failed: counts.failed, completed: counts.completed, paused };
    return { row, jobs: [...active.map((j) => [j, 'active'] as const), ...waiting.map((j) => [j, 'waiting'] as const), ...delayed.map((j) => [j, 'delayed'] as const), ...failed.map((j) => [j, 'failed'] as const)].map(([j, state]) => ({ key, j, state })) };
  }));
  const all = per.flatMap((p) => p.jobs).filter((x) => x.j);
  const names = await sourceNames(all.filter((x) => x.key === 'collect').map((x) => (x.j.data as { sourceId?: string }).sourceId).filter((s): s is string => !!s));
  const rows = all.map(({ key, j, state }) => toRow(key, j, state, names));
  return {
    queues: per.map((p) => p.row),
    running: rows.filter((r) => r.state === 'active').sort((a, b) => (a.at ?? 0) - (b.at ?? 0)),
    waiting: rows.filter((r) => r.state === 'waiting' || r.state === 'delayed').sort((a, b) => (a.runAt ?? 0) - (b.runAt ?? 0)).slice(0, 30),
    failed: rows.filter((r) => r.state === 'failed').sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 30),
  };
}

async function sourceNames(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await prisma.source.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

function toRow(key: QueueKey, j: Job, state: JobRow['state'], names: Map<string, string>): JobRow {
  const p = j.progress as { done?: number; total?: number } | number | undefined;
  const progress = p && typeof p === 'object' && typeof p.total === 'number' ? { done: p.done ?? 0, total: p.total } : null;
  const { what, href } = describe(key, j, names);
  return {
    queue: key, id: String(j.id), what, href, state, progress, attempts: j.attemptsMade,
    at: state === 'failed' ? (j.finishedOn ?? null) : state === 'active' ? (j.processedOn ?? null) : j.timestamp,
    runAt: j.timestamp + (j.delay ?? 0),
    error: state === 'failed' ? j.failedReason?.split('\n')[0].slice(0, 300) : undefined,
  };
}

/** One job in words, with a link to what it is about when there is one. */
export function describe(key: QueueKey, j: Pick<Job, 'name' | 'data'>, names = new Map<string, string>()): { what: string; href?: string } {
  const d = (j.data ?? {}) as Record<string, unknown>;
  const item = typeof d.itemId === 'string' ? d.itemId : undefined;
  switch (key) {
    case 'scheduler': return { what: SCHEDULES.find((s) => s.key === j.name)?.label ?? j.name };
    case 'collect': return { what: `${names.get(String(d.sourceId)) ?? String(d.sourceId)}${d.manual ? ' (run by hand)' : ''}`, href: `/admin/sources/${d.sourceId}` };
    case 'triage': return { what: Array.isArray(d.itemIds) ? `${d.itemIds.length} post${d.itemIds.length === 1 ? '' : 's'}` : 'New posts' };
    case 'draft': return { what: `${String(d.kind ?? 'Draft').toLowerCase().replace(/_/g, ' ')}${d.auto ? ' (agent)' : ''}`, href: item && `/items/${item}` };
    case 'factCheck': case 'snapshot': case 'fullText': return { what: `Post ${item}`, href: item && `/items/${item}` };
    case 'draftVerify': return { what: `Draft ${String(d.draftId)}` };
    case 'kb': return { what: `Document ${String(d.documentId)}`, href: `/knowledge/${d.documentId}` };
    case 'brief': return { what: `${String(d.kind ?? '').toLowerCase()} brief${d.date ? ` for ${d.date}` : ''}` };
    case 'community': return d.kind === 'daily' ? { what: 'Daily brief email', href: `/briefs/${d.briefId}` } : { what: d.kind === 'brief' ? 'Brief to subscribers' : 'Invitation', href: d.kind === 'brief' ? `/briefs/${d.briefId}` : undefined };
    case 'bootstrap': return { what: `Run ${String(d.runId)}: ${j.name}`, href: '/admin/bootstrap' };
    case 'scan': return { what: 'AI scan' };
    case 'stance': return { what: `Older posts, last ${String(d.days)} days`, href: '/entities' };
    case 'speech': return j.name === 'draft' || j.name === 'transient' ? { what: d.of === 'chat' ? 'Warsay answer read aloud' : 'Draft read aloud' } : { what: j.name === 'prune' ? 'Old brief audio' : 'Brief read aloud', href: `/briefs/${d.briefId}` };
    case 'eval': return { what: 'Triage evaluation', href: '/admin/eval' };
  }
}

/** Run a failed job again. Returns false when it is gone or no longer failed. */
export async function retryJob(key: QueueKey, id: string): Promise<boolean> {
  const j = await queue(QUEUES[key]).getJob(id);
  if (!j || !(await j.isFailed())) return false;
  await j.retry('failed');
  return true;
}
