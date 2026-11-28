/**
 * Apply the open proposals the agent made that now meet the rule for taking effect on their own
 * (lib/pipeline/fact-check.ts appliesOnItsOwn), for example after the rule was widened. Only a
 * post's latest check, on a post still unverified that no editor has decided, made since `--since`:
 * checks made before the fact-check rules changed (E196: judge the claim, not the reporting) are
 * never applied. Dry run by default.
 *
 *   docker exec -w /app erena-worker bun run scripts/apply-strong-proposals.ts --since 2026-11-17T22:27:00Z [--apply]
 */
import { prisma } from '@/lib/prisma';
import { appliesOnItsOwn, applyFactCheck } from '@/lib/pipeline/fact-check';

const apply = process.argv.includes('--apply');
const sinceArg = process.argv.indexOf('--since');
const since = sinceArg > 0 ? new Date(process.argv[sinceArg + 1]) : null;
if (!since || Number.isNaN(since.getTime())) {
  console.error('Give --since <ISO time>: only checks made under the current rules are applied.');
  process.exit(1);
}
const open = await prisma.factCheck.findMany({
  where: { status: 'PROPOSED', createdAt: { gte: since }, item: { veracity: 'UNVERIFIED', finalAction: null } },
  orderBy: { createdAt: 'desc' },
  select: { id: true, itemId: true, verdict: true, confidence: true, evidence: true, createdAt: true, item: { select: { oneLiner: true, title: true, factChecks: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true } } } } },
});
const due = open.filter((f) => f.item.factChecks[0]?.id === f.id && appliesOnItsOwn(f.verdict, f.confidence, (f.evidence as { kind: 'kb' | 'web'; url: string }[]) ?? []));
console.log(`${due.length} proposals meet the rule${apply ? ', applying' : ' (dry run: --apply to apply them)'}`);
for (const f of due) {
  console.log(`  ${f.itemId} ${f.verdict}/${f.confidence} ${(f.item.oneLiner ?? f.item.title).slice(0, 100)}`);
  if (apply) await applyFactCheck(f.id, null);
}
await prisma.$disconnect();
process.exit(0);
