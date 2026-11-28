/**
 * Regenerate the synthetic cohort (Admin → Synthetic data): wipe, simulate with a new size or seed,
 * write, extract baseline facts, re-run the rules and recreate demo accounts. Synthetic data only.
 */
import { audit } from '@/lib/audit';
import { simulateCohort } from '@/clinical/synthetic/simulator';
import { ensureCareTeam, ensureDemoPatients, seedPatientReported, staffDemoClinic, wipeCohort, writeCohort } from '@/clinical/data/cohort';
import { extractBaselineFor } from '@/clinical/extraction/run';
import { runRules } from '@/clinical/rules/run';
import { runRiskPipeline } from '@/clinical/risk/model';

export async function regenerateCohort(job: { size: number; seed: number; userId?: string }, progress?: (p: { step: string }) => void) {
  const referenceDate = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  progress?.({ step: 'simulating' });
  const cohort = simulateCohort({ size: job.size, seed: job.seed, referenceDate });
  progress?.({ step: 'writing' });
  await wipeCohort();
  const team = await ensureCareTeam();
  await writeCohort(cohort, { seed: job.seed, size: job.size, referenceDate }, team);
  const demo = await ensureDemoPatients(cohort);
  await staffDemoClinic(team);
  await seedPatientReported(cohort, demo.map((d) => d.patientId));
  progress?.({ step: 'extracting' });
  const facts = await extractBaselineFor(cohort);
  progress?.({ step: 'rules' });
  const rules = await runRules({ quiet: true, actorId: job.userId ?? null });
  await runRiskPipeline().catch(() => null);
  await audit(job.userId ?? null, 'cohort.regenerate', 'patients:all', { size: job.size, seed: job.seed, facts, flags: rules.opened });
  return { patients: cohort.length, facts, flags: rules.opened };
}
