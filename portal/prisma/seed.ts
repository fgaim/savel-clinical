/** Safe to re-run on every container start: upserts only. */
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { syncSources } from '../lib/sources';
import { importArticles } from '../lib/articles';
import { fillPostHandles } from '../lib/pipeline/ingest';

async function main() {
  const n = await syncSources();
  console.log(`seed: ${n} sources synced`);

  const art = await importArticles();
  console.log(`seed: articles ${art.created} new, ${art.updated} updated, ${art.kept} kept as edited here, ${art.failed} not readable, ${art.figures} figures added or updated`);

  const handles = await fillPostHandles();
  if (handles) console.log(`seed: author handles filled in from post links: ${handles}`);

  const email = process.env.ERENA_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.ERENA_ADMIN_PASSWORD;
  if (email && password) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (!existing) {
      await prisma.user.create({
        data: { email, name: process.env.ERENA_ADMIN_NAME ?? 'Admin', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 12) },
      });
      console.log(`seed: admin ${email} created`);
    }
  } else {
    console.log('seed: ERENA_ADMIN_EMAIL / ERENA_ADMIN_PASSWORD not set; no admin created');
  }
}

main().then(() => prisma.$disconnect()).catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
