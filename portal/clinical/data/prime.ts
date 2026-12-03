/**
 * Prepare demo content (Admin → Synthetic data): everything a walkthrough touches is generated
 * ahead of time through the normal pipelines, so the demo is fast and repeatable. Pair it with
 * "Demo mode: serve cached AI outputs" in Configuration → Pipeline to freeze it.
 */
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { createLogger } from '@/lib/logger';
import { generatePreVisitSummary } from '@/clinical/summary/generator';
import { explainFlag } from '@/clinical/explain';
import { buildClinicBrief } from '@/clinical/briefs';
import { extractNotes } from '@/clinical/extraction/run';
import { runRiskPipeline } from '@/clinical/risk/model';
import { runEvaluation } from '@/clinical/eval/harness';
import { seedSyntheticReviews } from '@/clinical/data/synthetic-reviews';

const log = createLogger('prime');

export async function primeDemo(userId: string | null, progress?: (p: { step: string; done?: number; total?: number }) => void) {
  const out = { summaries: 0, explanations: 0, extractions: 0, reviews: 0, brief: false, risk: false, eval: false };
  progress?.({ step: 'risk model' });
  out.risk = (await runRiskPipeline().catch(() => ({ ok: false }))).ok;
  const until = new Date(Date.now() + 3 * 86_400_000);
  const visits = await prisma.appointment.findMany({ where: { startsAt: { gte: new Date(Date.now() - 86_400_000), lt: until } }, select: { patientId: true }, distinct: ['patientId'], take: 40 });
  const demoPatients = (await prisma.user.findMany({ where: { role: 'PATIENT', patientId: { not: null } }, select: { patientId: true } })).map((u) => u.patientId!);
  const ids = [...new Set([...demoPatients, ...visits.map((v) => v.patientId)])];
  progress?.({ step: 'synthetic review history' });
  out.reviews = (await seedSyntheticReviews(ids).catch((e) => { log.warn({ err: (e as Error).message }, 'synthetic reviews failed'); return { reviewed: 0 }; })).reviewed;
  for (const [i, id] of ids.entries()) {
    progress?.({ step: 'pre-visit briefs', done: i, total: ids.length });
    try { await generatePreVisitSummary(id, userId); out.summaries++; } catch (e) { log.warn({ id, err: (e as Error).message }, 'brief failed'); }
  }
  const flags = await prisma.clinicalFlag.findMany({ where: { status: 'OPEN', severity: { in: ['RED', 'AMBER'] }, explanation: null, patientId: { in: ids } }, select: { id: true }, take: 60 });
  for (const [i, f] of flags.entries()) {
    progress?.({ step: 'flag explanations', done: i, total: flags.length });
    try { await explainFlag(f.id); out.explanations++; } catch (e) { log.warn({ id: f.id, err: (e as Error).message }, 'explanation failed'); }
  }
  for (const id of demoPatients.slice(0, 2)) {
    progress?.({ step: 'note extraction' });
    const r = await extractNotes({ patientId: id }).catch(() => null);
    out.extractions += r?.notes ?? 0;
  }
  progress?.({ step: 'clinic brief' });
  out.brief = !!(await buildClinicBrief(new Date(), { email: false }).catch(() => null));
  progress?.({ step: 'evaluation' });
  out.eval = !!(await runEvaluation({ triggeredById: userId }).catch((e) => { log.warn({ err: (e as Error).message }, 'eval failed'); return null; }));
  await audit(userId, 'demo.prime', 'patients:cohort', out);
  return out;
}
