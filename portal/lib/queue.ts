/**
 * Every queue and its typed enqueue helper lives here; workers/*.worker.ts consume them
 * and workers/index.ts registers them (savel-core convention).
 */
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '@/lib/config';

export const QUEUES = {
  collect: 'erena-collect',
  triage: 'erena-triage',
  brief: 'erena-brief',
  draft: 'erena-draft',
  draftVerify: 'erena-draft-verify',
  kb: 'erena-kb',
  snapshot: 'erena-snapshot',
  eval: 'erena-eval',
  scheduler: 'erena-scheduler',
  factCheck: 'erena-factcheck',
  bootstrap: 'erena-bootstrap',
  community: 'erena-community',
  scan: 'erena-scan',
  stance: 'erena-stance',
  speech: 'erena-speech',
  fullText: 'erena-fulltext',
} as const;

export type CollectJob = { sourceId: string; manual?: boolean };
export type TriageJob = { itemIds?: string[] };
export type BriefJob = { kind: 'DAILY' | 'WEEKLY'; date?: string; archive?: boolean };
export type DraftJob = {
  itemId: string;
  kind: 'REBUTTAL_THREAD' | 'SHORT_REPLY' | 'ARTICLE' | 'PLATFORM_REPORT' | 'SHARE_POST' | 'LETTER_TO_EDITOR' | 'ACADEMIC_RESPONSE' | 'TRANSLATION';
  userId?: string;
  auto?: boolean;
  /** A redraft: the register, the editor's instruction and the draft it revises (E144). */
  tone?: 'DIPLOMATIC' | 'ACADEMIC' | 'SOCIAL';
  instruction?: string;
  baseDraftId?: string;
  lang?: 'ti' | 'am' | 'ar' | 'en';
};

/** Re-check an edited draft's citations against its stored evidence. */
export type DraftVerifyJob = { draftId: string };

export type KbJob = { documentId: string };
export type SnapshotJob = { itemId: string };
export type EvalJob = { triggeredById?: string };
export type FactCheckJob = { itemId: string };
/** Read a post's page for its full text (E208). */
export type FullTextJob = { itemId: string };
/** collect: fetch and ingest the run's windows; check: wait for its triage, then enrich. */
export type BootstrapJob = { runId: string; step: 'collect' | 'check' };
/** Email to the extended community (E142): an invitation, or an approved brief to the list. */
/** "Scan for issues" with AI (E152): one run, already created. */
export type ScanJob = { runId: string };
/** Label the stance of older relevant posts that predate stance labels (E162). */
export type StanceJob = { days: number; userId: string };
/** Brief audio (E185): record the current text, or delete recordings of text a brief no longer has. */
export type SpeechJob = { kind: 'brief'; briefId: string } | { kind: 'prune'; briefId: string } | { kind: 'article'; articleId: string } | { kind: 'article-prune'; articleId: string } | { kind: 'article-published'; articleId: string } | { kind: 'transient'; of: 'drafts' | 'chat'; id: string } | { kind: 'draft'; draftId: string } /* queued by v0.1.36 */;
export type CommunityJob = { kind: 'invite'; subscriberId: string; inviter: string } | { kind: 'brief'; briefId: string } | { kind: 'daily'; briefId: string };

let connection: IORedis | undefined;
export function redis(): IORedis {
  connection ??= new IORedis(config.redisUrl(), { maxRetriesPerRequest: null });
  return connection;
}

const queues = new Map<string, Queue>();
export function queue(name: string): Queue {
  let q = queues.get(name);
  if (!q) {
    q = new Queue(name, {
      connection: redis(),
      defaultJobOptions: { removeOnComplete: 500, removeOnFail: 1000, attempts: 2, backoff: { type: 'exponential', delay: 30_000 } },
    });
    queues.set(name, q);
  }
  return q;
}

export async function enqueueCollect(job: CollectJob, delayMs = 0) {
  // jobId dedupes: a source already queued is not queued twice.
  await queue(QUEUES.collect).add('collect', job, { delay: delayMs, jobId: `collect-${job.sourceId}-${job.manual ? Date.now() : Math.floor(Date.now() / 60_000)}` });
}

export async function enqueueTriage(job: TriageJob = {}) {
  await queue(QUEUES.triage).add('triage', job, { delay: 5_000 });
}

/** A brief whose summary the model could not write is retried: 4 attempts over ~35 minutes (5, 10, 20 min). */
export const BRIEF_RETRY = { attempts: 4, backoff: { type: 'exponential' as const, delay: 5 * 60_000 } };

export async function enqueueBrief(job: BriefJob) {
  await queue(QUEUES.brief).add('brief', job, BRIEF_RETRY);
}

const regenerateId = (briefId: string) => `brief-regenerate-${briefId}`;

/**
 * Rebuild one brief. One job per brief: a second click while it runs adds nothing, and the
 * brief page can tell it is still running (briefRegenerating).
 */
export async function enqueueBriefRegenerate(briefId: string, job: BriefJob) {
  const prev = await queue(QUEUES.brief).getJob(regenerateId(briefId));
  if (prev && ((await prev.isCompleted()) || (await prev.isFailed()))) await prev.remove();
  await queue(QUEUES.brief).add('brief', job, { ...BRIEF_RETRY, jobId: regenerateId(briefId) });
}

/** Whether this brief is being rebuilt (waiting, running or between retries). */
export async function briefRegenerating(briefId: string): Promise<boolean> {
  const j = await queue(QUEUES.brief).getJob(regenerateId(briefId)).catch(() => undefined);
  if (!j) return false;
  const state = await j.getState();
  return state === 'waiting' || state === 'active' || state === 'delayed' || state === 'prioritized' || state === 'waiting-children';
}

export async function enqueueDraft(job: DraftJob) {
  // An agent draft is queued once per item, however often the item is re-routed.
  // A failed agent job is retried once, then removed so the item can be proposed again.
  // (Jobs that failed before removal was set up are cleared here, or the id stays taken.)
  if (job.auto) {
    const stale = await queue(QUEUES.draft).getJob(`draft-auto-${job.itemId}`);
    if (stale && (await stale.isFailed())) await stale.remove();
  }
  await queue(QUEUES.draft).add('draft', job, job.auto
    ? { jobId: `draft-auto-${job.itemId}`, attempts: 2, backoff: { type: 'fixed', delay: 60_000 }, removeOnFail: true }
    : { attempts: 1 });
}

export async function enqueueDraftVerify(job: DraftVerifyJob) {
  // Each edit gets its own job; a result for text edited again since is discarded by the worker.
  await queue(QUEUES.draftVerify).add('draft-verify', job, { attempts: 2, backoff: { type: 'fixed', delay: 30_000 } });
}

export async function enqueueKb(job: KbJob) {
  await queue(QUEUES.kb).add('kb', job, { attempts: 2, jobId: `kb-${job.documentId}-${Math.floor(Date.now() / 60_000)}` });
}

export async function enqueueSnapshot(job: SnapshotJob) {
  // One job per item while it is in flight; a finished one must not block a fresh snapshot.
  const id = `snapshot-${job.itemId}`;
  const prev = await queue(QUEUES.snapshot).getJob(id);
  if (prev && ((await prev.isCompleted()) || (await prev.isFailed()))) await prev.remove();
  await queue(QUEUES.snapshot).add('snapshot', job, { attempts: 1, jobId: id });
}

export async function enqueueEval(job: EvalJob) {
  await queue(QUEUES.eval).add('eval', job, { attempts: 1 });
}

/** Once per item: the fetch records its attempt, so a second job finds nothing to do. */
export async function enqueueFullText(job: FullTextJob) {
  const id = `fulltext-${job.itemId}`;
  const prev = await queue(QUEUES.fullText).getJob(id);
  if (prev && ((await prev.isCompleted()) || (await prev.isFailed()))) await prev.remove();
  await queue(QUEUES.fullText).add('fulltext', job, { jobId: id, attempts: 1 });
}

export async function enqueueFactCheck(job: FactCheckJob) {
  // One check per item in flight; a finished or failed one does not block asking again.
  const id = `factcheck-${job.itemId}`;
  const prev = await queue(QUEUES.factCheck).getJob(id);
  if (prev && ((await prev.isCompleted()) || (await prev.isFailed()))) await prev.remove();
  await queue(QUEUES.factCheck).add('factcheck', job, { jobId: id, attempts: 2, backoff: { type: 'fixed', delay: 60_000 } });
}

/** One step of a bootstrap run; `check` re-arms itself (delayed) until the run's posts are triaged. */
export async function enqueueBootstrap(job: BootstrapJob, delayMs = 0) {
  await queue(QUEUES.bootstrap).add(job.step, job, { delay: delayMs, attempts: 1, jobId: `bootstrap-${job.runId}-${job.step}-${Date.now()}` });
}

export async function enqueueCommunity(job: CommunityJob, delayMs = 0) {
  // jobId dedupes: a brief is sent to the list once, whoever clicks twice.
  const jobId = job.kind === 'brief' ? `community-brief-${job.briefId}` : job.kind === 'daily' ? `community-daily-${job.briefId}` : `community-invite-${job.subscriberId}-${Date.now()}`;
  await queue(QUEUES.community).add(job.kind, job, { jobId, attempts: 1, delay: delayMs });
}

/** When a daily brief's emails are due to go out, while that is still ahead (null once sent or if none is planned). */
export async function dailyEmailDue(briefId: string): Promise<Date | null> {
  const j = await queue(QUEUES.community).getJob(`community-daily-${briefId}`).catch(() => undefined);
  if (!j || !(await j.isDelayed().catch(() => false))) return null;
  return new Date(j.timestamp + (j.opts.delay ?? 0));
}

/** One backfill at a time: a second request while one runs is ignored; a finished one does not block a new one. */
export async function enqueueStanceBackfill(job: StanceJob) {
  const prev = await queue(QUEUES.stance).getJob('stance-backfill');
  if (prev && ((await prev.isCompleted()) || (await prev.isFailed()))) await prev.remove();
  await queue(QUEUES.stance).add('backfill', job, { jobId: 'stance-backfill', attempts: 1, removeOnComplete: true });
}

export async function enqueueScan(job: ScanJob) {
  await queue(QUEUES.scan).add('scan', job, { jobId: `scan-${job.runId}`, attempts: 1 });
}

export async function enqueueSpeech(job: SpeechJob) {
  // The brief's audioStatus claim keeps a second listener from queuing a duplicate recording.
  await queue(QUEUES.speech).add(job.kind, job, { attempts: 1 });
}
