/**
 * Savel Clinical seed. Safe to re-run on every container start: it only fills what is missing.
 *   - the first admin (CLINICAL_ADMIN_EMAIL / CLINICAL_ADMIN_PASSWORD),
 *   - the synthetic care team and demo patient accounts,
 *   - the first rule-set version (from config/rules),
 *   - the synthetic cohort (CLINICAL_COHORT_SIZE, default 1,000) and a first rules run,
 *   - the knowledge-base source registry (config/knowledge/sources.yaml).
 * Synthetic data only.
 */
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { simulateCohort } from '../clinical/synthetic/simulator';
import { ensureCareTeam, ensureDemoPatients, seedPatientReported, staffDemoClinic, writeCohort } from '../clinical/data/cohort';
import { ensureRuleSets } from '../clinical/rules/active';
import { runRules } from '../clinical/rules/run';
import { extractBaselineFor } from '../clinical/extraction/run';
import { loadSyntheticConfig } from '../clinical/config-loader';

async function main() {
  const email = process.env.CLINICAL_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.CLINICAL_ADMIN_PASSWORD;
  let adminId: string | null = null;
  if (email && password) {
    const existing = await prisma.user.findUnique({ where: { email } });
    adminId = existing?.id ?? (await prisma.user.create({ data: { email, name: process.env.CLINICAL_ADMIN_NAME ?? 'Admin', title: 'Platform administrator', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 12) } })).id;
    if (!existing) console.log(`seed: admin ${email} created`);
  } else {
    console.log('seed: CLINICAL_ADMIN_EMAIL / CLINICAL_ADMIN_PASSWORD not set; no admin created');
  }

  const team = await ensureCareTeam();
  console.log(`seed: care team ready (${team.size} synthetic staff accounts)`);
  await ensureRuleSets(adminId);

  if ((await prisma.patient.count()) === 0) {
    const cfg = loadSyntheticConfig();
    const size = Number(process.env.CLINICAL_COHORT_SIZE ?? cfg.default_cohort_size);
    const referenceDate = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
    const t0 = Date.now();
    const cohort = simulateCohort({ size, seed: cfg.default_seed, referenceDate });
    await writeCohort(cohort, { seed: cfg.default_seed, size, referenceDate }, team);
    const demo = await ensureDemoPatients(cohort);
    await staffDemoClinic(team);
    console.log(`seed: ${size} synthetic patients written in ${Math.round((Date.now() - t0) / 1000)}s; demo patients ${demo.map((d) => d.email).join(', ')}`);
    const pros = await seedPatientReported(cohort, demo.map((d) => d.patientId));
    console.log(`seed: ${pros} patient-reported submissions`);
    const facts = await extractBaselineFor(cohort);
    console.log(`seed: ${facts} note facts extracted (baseline)`);
    const r = await runRules({ quiet: true });
    console.log(`seed: rules ${r.version}: ${r.opened} flags opened over ${r.patients} patients in ${Math.round(r.ms / 1000)}s`);
  } else {
    console.log(`seed: cohort present (${await prisma.patient.count()} patients)`);
  }

  // The knowledge base is synced and ingested by the worker on start (network fetches, rate limits).
}

main().then(() => prisma.$disconnect()).catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
