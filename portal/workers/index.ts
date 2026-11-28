/**
 * Savel Clinical worker: owns all long-running work (rules over the cohort, note extraction,
 * summaries, explanations, clinic briefs, knowledge ingestion, evaluation, cohort generation).
 * Recurring work is BullMQ job schedulers, not host cron (savel-core / erena convention).
 */
import { writeFileSync } from 'node:fs';
import { Worker } from 'bullmq';
import { QUEUES, redis, enqueueKb, type RulesJob, type BacktestJob, type ExtractionJob, type SummaryJob, type ExplanationJob, type BriefJob, type KbJob, type CohortJob, type EvalJob } from '@/lib/queue';
import { syncClinicalKnowledge } from '@/clinical/knowledge/sync';
import { runRiskPipeline } from '@/clinical/risk/model';
import { prisma } from '@/lib/prisma';
import { ingestDocument } from '@/lib/kb-ingest';
import { applySchedules, scheduledFor } from '@/lib/schedules';
import { clearPromptCache } from '@/lib/prompts';
import { createLogger } from '@/lib/logger';
import { runRules } from '@/clinical/rules/run';
import { backtestRuleSet } from '@/clinical/rules/backtest';
import { extractNotes } from '@/clinical/extraction/run';
import { generatePreVisitSummary } from '@/clinical/summary/generator';
import { explainFlag } from '@/clinical/explain';
import { buildClinicBrief } from '@/clinical/briefs';
import { regenerateCohort } from '@/clinical/data/regenerate';
import { primeDemo } from '@/clinical/data/prime';
import { runEvaluation } from '@/clinical/eval/harness';

const log = createLogger('worker');
const connection = redis();

const workers = [
  new Worker<RulesJob | BacktestJob>(QUEUES.rules, async (job) => {
    if (job.name === 'backtest') return backtestRuleSet((job.data as BacktestJob).ruleSetId);
    const d = job.data as RulesJob;
    return runRules({ patientIds: d.patientIds, onProgress: (done) => void job.updateProgress({ done, total: d.patientIds?.length ?? done }) });
  }, { connection, concurrency: 1 }),

  new Worker<ExtractionJob>(QUEUES.extraction, async (job) => extractNotes(job.data, (p) => void job.updateProgress(p)), { connection, concurrency: 2 }),

  new Worker<SummaryJob>(QUEUES.summary, async (job) => ({ summaryId: await generatePreVisitSummary(job.data.patientId, job.data.userId ?? null) }), { connection, concurrency: 2 }),

  new Worker<ExplanationJob>(QUEUES.explanation, async (job) => explainFlag(job.data.flagId), { connection, concurrency: 3 }),

  new Worker<BriefJob>(QUEUES.brief, async (job) => ({ briefId: await buildClinicBrief(new Date(job.data.date ?? job.timestamp), { email: false }) }), { connection, concurrency: 1 }),

  new Worker<KbJob>(QUEUES.kb, async (job) => {
    const r = await ingestDocument(job.data.documentId);
    // Transient failures (the sidecar restarting, EMA rate limits) are retried with backoff.
    if (r.error && /socket|ECONNREFUSED|ECONNRESET|fetch failed|timed? ?out|aborted|429|Too Many/i.test(r.error)) throw new Error(r.error);
    return r;
  }, { connection, concurrency: 1, limiter: { max: 1, duration: 4000 } }),

  new Worker<CohortJob | { userId: string | null }>(QUEUES.cohort, async (job) => (job.name === 'prime' ? primeDemo((job.data as { userId: string | null }).userId, (p) => void job.updateProgress(p)) : regenerateCohort(job.data as CohortJob, (p) => void job.updateProgress(p))), { connection, concurrency: 1 }),

  // Read prompts fresh: a run right after a prompt change must measure the new prompt.
  new Worker<EvalJob>(QUEUES.eval, async (job) => {
    clearPromptCache();
    return { runId: await runEvaluation({ triggeredById: job.data.triggeredById ?? null, onProgress: (p) => void job.updateProgress(p) }) };
  }, { connection, concurrency: 1 }),

  new Worker(QUEUES.scheduler, async (job) => {
    if (job.name === 'rules') return runRules({});
    if (job.name === 'brief-weekly') return { briefId: await buildClinicBrief(scheduledFor(job), { email: true }) };
    return null;
  }, { connection, concurrency: 1 }),
];

for (const w of workers) {
  w.on('failed', (job, err) => log.warn({ queue: w.name, jobId: job?.id, err: err.message }, 'job failed'));
}

async function schedule() {
  const kb = await syncClinicalKnowledge().catch((e) => { log.warn({ err: (e as Error).message }, 'knowledge sync failed'); return [] as string[]; });
  for (const documentId of kb) await enqueueKb({ documentId });
  // The sidecar keeps the risk model in memory: train it (and store predictions) when none exist.
  if (!(await prisma.riskPrediction.count())) runRiskPipeline().then((r) => log.info({ ok: r.ok, predicted: r.predicted, auroc: r.metrics?.auroc }, 'risk model trained')).catch((e) => log.warn({ err: (e as Error).message }, 'risk model training failed'));
  await applySchedules(); // cron patterns come from Admin → Configuration → Schedules
  log.info({ kbPending: kb.length }, 'worker started; schedules registered');
}

// Heartbeat for the container healthcheck.
setInterval(() => writeFileSync('/tmp/worker-heartbeat', String(Date.now())), 30_000);
writeFileSync('/tmp/worker-heartbeat', String(Date.now()));

await schedule();
