/**
 * Background jobs at a glance (E164): every BullMQ queue's waiting, running, scheduled and failed
 * jobs, what each job is about in plain words, its progress, and a retry for failures.
 *
 * Self-contained on purpose (only the queue registry and a lookup for names), so the same page
 * can be lifted back into savel-core or erena: swap QUEUE_INFO and describe() for that app's queues.
 */
import type { Job } from 'bullmq';
import { QUEUES, queue } from '@/lib/queue';
import { SCHEDULES } from '@/lib/schedules';

export type QueueKey = keyof typeof QUEUES;

/** What each queue does, for people who never saw the code. */
export const QUEUE_INFO: Record<QueueKey, { label: string; what: string }> = {
  scheduler: { label: 'Schedules', what: 'Starts recurring work: rule re-evaluation and the weekly clinic brief.' },
  rules: { label: 'Rules engine', what: 'Evaluates the active rule set over patients and opens, updates or closes flags. Also backtests draft rule versions. No LLM.' },
  extraction: { label: 'Note extraction', what: 'Reads clinical notes into structured facts with source spans, and marks conflicts with structured data.' },
  summary: { label: 'Pre-visit summaries', what: 'Writes the one-page pre-visit brief and verifies every sentence against its sources.' },
  explanation: { label: 'Flag explanations', what: 'Explains a flag in plain language from its record and citation.' },
  brief: { label: 'Clinic briefs', what: 'Writes the weekly clinic brief.' },
  kb: { label: 'Knowledge base', what: 'Reads documents into the knowledge base.' },
  cohort: { label: 'Synthetic cohort', what: 'Regenerates the synthetic cohort from a seed (admins only).' },
  eval: { label: 'Evaluation', what: 'Measures rules, extraction, summaries, Q&A and the risk model against the synthetic ground truth.' },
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
  const names = new Map<string, string>();
  const rows = all.map(({ key, j, state }) => toRow(key, j, state, names));
  return {
    queues: per.map((p) => p.row),
    running: rows.filter((r) => r.state === 'active').sort((a, b) => (a.at ?? 0) - (b.at ?? 0)),
    waiting: rows.filter((r) => r.state === 'waiting' || r.state === 'delayed').sort((a, b) => (a.runAt ?? 0) - (b.runAt ?? 0)).slice(0, 30),
    failed: rows.filter((r) => r.state === 'failed').sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 30),
  };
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
  void names;
  const count = (ids: unknown, one: string) => (Array.isArray(ids) ? `${ids.length} ${one}${ids.length === 1 ? '' : 's'}` : null);
  switch (key) {
    case 'scheduler': return { what: SCHEDULES.find((s) => s.key === j.name)?.label ?? j.name };
    case 'rules': return j.name === 'backtest' ? { what: `Backtest of rule set ${String(d.ruleSetId)}`, href: '/rules' } : { what: count(d.patientIds, 'patient') ?? 'Whole cohort', href: '/worklist' };
    case 'extraction': return { what: count(d.noteIds, 'note') ?? (d.patientId ? `Notes of patient ${String(d.patientId)}` : 'Notes') };
    case 'summary': return { what: `Pre-visit summary`, href: `/patients/${String(d.patientId)}/summary` };
    case 'explanation': return { what: `Flag ${String(d.flagId)}`, href: `/flags/${String(d.flagId)}` };
    case 'kb': return { what: `Document ${String(d.documentId)}`, href: `/knowledge/${d.documentId}` };
    case 'brief': return { what: `Weekly clinic brief${d.date ? ` for ${d.date}` : ''}`, href: '/briefs' };
    case 'cohort': return { what: `${String(d.size)} patients, seed ${String(d.seed)}`, href: '/admin/data' };
    case 'eval': return { what: 'Full evaluation', href: '/eval' };
  }
}

/** Run a failed job again. Returns false when it is gone or no longer failed. */
export async function retryJob(key: QueueKey, id: string): Promise<boolean> {
  const j = await queue(QUEUES[key]).getJob(id);
  if (!j || !(await j.isFailed())) return false;
  await j.retry('failed');
  return true;
}
