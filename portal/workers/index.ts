/**
 * Savel Clinical BullMQ Worker.
 * Processes batch rules re-evaluation, LLM note extraction, and full evaluation runs.
 */
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { Worker } from 'bullmq';
import { bullConnection, QUEUE_NAMES } from '@/lib/queue';
import { createLogger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { loadPatientSnapshot } from '@/clinical/db-sync';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import { extractNoteFacts } from '@/clinical/extraction/extractor';
import { runFullEvaluation } from '@/clinical/eval/harness';
import { generateSyntheticCohort } from '@/clinical/synthetic/generator';
import type { Prisma } from '@/generated/prisma/client';

const log = createLogger('worker');
const conn = bullConnection();

const heartbeat = setInterval(() => {
  try {
    writeFileSync('/tmp/worker-heartbeat', String(Math.floor(Date.now() / 1000)));
  } catch {
    /* ignore */
  }
}, 15_000);

const rulesWorker = new Worker(
  QUEUE_NAMES.rules,
  async (job) => {
    const targetId = (job.data as { patientId?: string | null }).patientId;
    const patients = targetId
      ? [{ id: targetId }]
      : await prisma.patient.findMany({ select: { id: true } });

    let evaluated = 0;
    for (const { id } of patients) {
      const snap = await loadPatientSnapshot(id);
      if (!snap) continue;
      const flags = evaluatePatientRules(snap);
      await prisma.clinicalFlag.deleteMany({ where: { patientId: id, status: 'OPEN' } });
      await prisma.clinicalFlag.createMany({
        data: flags.map((fl) => ({
          patientId: id,
          ruleId: fl.ruleId,
          ruleVersion: fl.ruleVersion,
          ruleName: fl.ruleName,
          ruleValidationStatus: fl.ruleValidationStatus,
          severity: fl.severity,
          title: fl.title,
          promptForReview: fl.promptForReview,
          citationKey: fl.citationKey,
          citationText: fl.citationText,
          triggeringEventIds: fl.triggeringEventIds,
          computedValues: fl.computedValues as unknown as Prisma.InputJsonValue,
        })),
      });
      evaluated++;
    }
    await audit(null, 'rules.evaluated', targetId ? `patient:${targetId}` : 'cohort:all', { evaluated });
    log.info({ evaluated }, 'Rules evaluation job finished');
  },
  { connection: conn },
);

const extractWorker = new Worker(
  QUEUE_NAMES.extract,
  async (job) => {
    const targetId = (job.data as { patientId?: string | null }).patientId;
    if (!targetId) return;
    const snap = await loadPatientSnapshot(targetId);
    if (!snap) return;

    for (const note of snap.notes) {
      const res = await extractNoteFacts(note, snap, { useLlm: true });
      await prisma.extractedFact.deleteMany({ where: { noteId: note.id } });
      if (res.facts.length) {
        await prisma.extractedFact.createMany({
          data: res.facts.map((f) => ({
            patientId: snap.id,
            noteId: f.noteId,
            factType: f.factType,
            field: f.field,
            value: f.value,
            unit: f.unit ?? null,
            sourceSpanStart: f.sourceSpanStart,
            sourceSpanEnd: f.sourceSpanEnd,
            sourceQuote: f.sourceQuote,
            confidence: f.confidence,
            conflictStatus: f.conflictStatus,
            conflictDetail: f.conflictDetail ?? null,
            extractorModel: res.model,
            promptVersion: res.promptVersion,
          })),
        });
      }
      await prisma.clinicalNote.update({ where: { id: note.id }, data: { extractedAt: new Date() } });
    }
    await audit(null, 'extraction.completed', `patient:${targetId}`);
  },
  { connection: conn },
);

const evalWorker = new Worker(
  QUEUE_NAMES.eval,
  async () => {
    const cohort = generateSyntheticCohort(200, 20261128);
    const res = await runFullEvaluation(cohort);
    await prisma.evalRun.create({
      data: {
        kind: 'full',
        model: 'worker-eval',
        rulesVer: res.rulesVer,
        passed: res.passed,
        metrics: res as unknown as Prisma.InputJsonValue,
        report: res.report,
      },
    });
    log.info({ passed: res.passed }, 'Evaluation run completed');
  },
  { connection: conn },
);

log.info('Savel Clinical worker started');

process.on('SIGTERM', async () => {
  clearInterval(heartbeat);
  await Promise.all([rulesWorker.close(), extractWorker.close(), evalWorker.close()]);
  await prisma.$disconnect();
  process.exit(0);
});
