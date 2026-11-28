/**
 * Every queue and its typed enqueue helper lives here; workers/index.ts consumes them
 * (savel-core / erena convention).
 */
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '@/lib/config';

export const QUEUES = {
  scheduler: 'clinical-scheduler',
  rules: 'clinical-rules',
  extraction: 'clinical-extraction',
  summary: 'clinical-summary',
  explanation: 'clinical-explanation',
  brief: 'clinical-brief',
  kb: 'clinical-kb',
  cohort: 'clinical-cohort',
  eval: 'clinical-eval',
} as const;

/** Re-run the active rule set: one patient, a list, or the whole cohort (no ids). */
export type RulesJob = { patientIds?: string[]; reason?: string; ruleSetVersion?: string };
export type ExtractionJob = { noteIds?: string[]; patientId?: string };
export type SummaryJob = { patientId: string; userId?: string };
export type ExplanationJob = { flagId: string };
export type BriefJob = { kind: 'WEEKLY'; date?: string };
export type KbJob = { documentId: string };
export type CohortJob = { size: number; seed: number; userId?: string };
export type EvalJob = { triggeredById?: string };
export type BacktestJob = { ruleSetId: string };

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

export const BRIEF_RETRY = { attempts: 4, backoff: { type: 'exponential' as const, delay: 5 * 60_000 } };

export async function enqueueRules(job: RulesJob = {}) {
  await queue(QUEUES.rules).add(job.patientIds ? 'patients' : 'cohort', job, { attempts: 1 });
}
export async function enqueueBacktest(job: BacktestJob) {
  await queue(QUEUES.rules).add('backtest', job, { attempts: 1, jobId: `backtest-${job.ruleSetId}-${Date.now()}` });
}
export async function enqueueExtraction(job: ExtractionJob) {
  await queue(QUEUES.extraction).add('extract', job, { attempts: 2 });
}
export async function enqueueSummary(job: SummaryJob) {
  await queue(QUEUES.summary).add('summary', job, { attempts: 2, jobId: `summary-${job.patientId}-${Math.floor(Date.now() / 10_000)}` });
}
export async function enqueueExplanation(job: ExplanationJob) {
  await queue(QUEUES.explanation).add('explain', job, { attempts: 2, jobId: `explain-${job.flagId}` });
}
export async function enqueueBrief(job: BriefJob) {
  await queue(QUEUES.brief).add('brief', job, BRIEF_RETRY);
}
export async function enqueueKb(job: KbJob) {
  await queue(QUEUES.kb).add('kb', job, { attempts: 6, backoff: { type: 'exponential', delay: 20_000 }, jobId: `kb-${job.documentId}-${Math.floor(Date.now() / 60_000)}` });
}
export async function enqueuePrime(userId: string | null) {
  await queue(QUEUES.cohort).add('prime', { userId }, { attempts: 1, jobId: `prime-${Date.now()}` });
}
export async function enqueueCohort(job: CohortJob) {
  await queue(QUEUES.cohort).add('regenerate', job, { attempts: 1, jobId: `cohort-${Date.now()}` });
}
export async function enqueueEval(job: EvalJob) {
  await queue(QUEUES.eval).add('eval', job, { attempts: 1 });
}
