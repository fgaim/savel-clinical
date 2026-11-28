/**
 * Check again, with the current fact-check rules (E196), the open posts waiting in Check: Rebut
 * posts whose claim is unverified, still inside the response window, that no editor has decided.
 * Their earlier proposals were made under the old rules (which judged whether a report was
 * accurate rather than whether its claim is true) and are left as they are, superseded by the new
 * check. Dry run by default: prints what it would queue. `--apply` queues them on the fact-check
 * queue, at most `--limit` (default 60, the daily cap).
 *
 *   docker exec -w /app erena-worker bun run scripts/recheck-claims.ts [--apply] [--limit 60]
 */
import { prisma } from '@/lib/prisma';
import { enqueueFactCheck } from '@/lib/queue';
import { RESPONSE_WINDOW_DAYS } from '@/lib/queues';

const apply = process.argv.includes('--apply');
const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : 60;

const items = await prisma.item.findMany({
  where: {
    status: 'TRIAGED', parentUrl: null, relevance: { gte: 4 }, veracity: 'UNVERIFIED', closedAt: null, finalAction: null,
    action: 'REBUT',
    occurredAt: { gte: new Date(Date.now() - RESPONSE_WINDOW_DAYS * 86_400_000) },
    factChecks: { none: { status: { in: ['APPLIED', 'ACCEPTED'] } } },
  },
  orderBy: { score: 'desc' },
  take: limit,
  select: { id: true, oneLiner: true, title: true },
});
console.log(`${items.length} open posts in Check${apply ? ', queued for a new check' : ' (dry run: --apply to queue them)'}`);
for (const it of items) {
  console.log(`  ${it.id} ${(it.oneLiner ?? it.title).slice(0, 110)}`);
  if (apply) await enqueueFactCheck({ itemId: it.id });
}
await prisma.$disconnect();
process.exit(0);
