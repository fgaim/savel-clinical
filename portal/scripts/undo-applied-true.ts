/**
 * Undo "true" verdicts the agent applied on its own to posts that target Eritrea, before E199 ruled
 * it out: on such posts "true" usually meant only that the accusation or statement was made. Each
 * post is unverified again and route() returns it to Check; the check is marked overruled, with an
 * audit entry. Posts an editor has decided are left alone. Dry run by default.
 *
 *   docker exec -w /app erena-worker bun run scripts/undo-applied-true.ts [--apply]
 */
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { route } from '@/lib/pipeline/triage';

const apply = process.argv.includes('--apply');
const checks = await prisma.factCheck.findMany({
  where: { status: 'APPLIED', verdict: 'SUPPORTED', item: { target: 'ERITREA_TARGETED', finalAction: null } },
  include: { item: true },
});
console.log(`${checks.length} true verdicts applied to posts that target Eritrea${apply ? ', undoing' : ' (dry run: --apply to undo them)'}`);
for (const fc of checks) {
  const it = fc.item;
  const action = route({ relevance: it.relevance ?? 0, significance: it.significance ?? 0, target: it.target ?? 'OTHER', harm: it.harm ?? 'NONE', veracity: 'UNVERIFIED', topics: it.topics, stance: it.stance }, { comment: !!it.parentUrl });
  console.log(`  ${it.id} ${it.action} → ${action}: ${(it.oneLiner ?? it.title).slice(0, 100)}`);
  if (!apply) continue;
  await prisma.$transaction([
    prisma.factCheck.update({ where: { id: fc.id }, data: { status: 'REJECTED', reviewedAt: new Date(), reviewNote: 'Overruled automatically: "true" here meant only that the statement was made (E199).' } }),
    prisma.item.update({ where: { id: it.id }, data: { veracity: 'UNVERIFIED', action } }),
  ]);
  await audit(null, 'factcheck.overturn', `factcheck:${fc.id}`, { itemId: it.id, verdict: fc.verdict, via: 'scripts/undo-applied-true.ts' });
}
await prisma.$disconnect();
process.exit(0);
