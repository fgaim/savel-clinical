import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { seedKnowledgeBase, seedSyntheticCohortIfEmpty } from '@/clinical/db-sync';

async function main() {
  const adminEmail = (process.env.CLINICAL_ADMIN_EMAIL ?? 'admin@clinical.savel.ai').trim().toLowerCase();
  const adminPassword = process.env.CLINICAL_ADMIN_PASSWORD ?? 'clinical1234';
  const adminName = process.env.CLINICAL_ADMIN_NAME ?? 'Admin';

  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    const hash = await bcrypt.hash(adminPassword, 10);
    await prisma.user.create({
      data: { email: adminEmail, name: adminName, passwordHash: hash, role: 'ADMIN', status: 'ACTIVE' },
    });
    console.log(`Seeded admin user: ${adminEmail}`);
  }

  // Demo clinician account for walkthroughs
  const clinicianEmail = 'clinician@clinical.savel.ai';
  const existingClinician = await prisma.user.findUnique({ where: { email: clinicianEmail } });
  if (!existingClinician) {
    const hash = await bcrypt.hash('clinician1234', 10);
    await prisma.user.create({
      data: { email: clinicianEmail, name: 'Dr. Astrid Lindholm (Demo)', passwordHash: hash, role: 'CLINICIAN', status: 'ACTIVE' },
    });
    console.log(`Seeded demo clinician: ${clinicianEmail}`);
  }

  await seedKnowledgeBase();
  console.log('Seeded public clinical knowledge base (EULAR, EMA SmPC, PubMed).');

  const cohort = await seedSyntheticCohortIfEmpty(200);
  console.log(`Synthetic RA cohort ready (${cohort.count} patients, newly seeded: ${cohort.seeded}).`);
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
