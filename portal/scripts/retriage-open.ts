/**
 * Re-triage, under the current prompt and route(), the open posts in a queue that no editor has
 * decided (E203). A verdict the fact-checker applied on its own is kept: after the new labels the
 * item takes that verdict again (as a statement on record if it now targets Eritrea) and route()
 * re-decides its queue. Items an editor decided (finalAction) are never touched. Dry run by default.
 * `--reroute` keeps the labels and only lets route() re-decide the queue (no model calls), e.g.
 * after a change to route() alone (E205).
 *
 *   docker exec -w /app erena-worker bun run scripts/retriage-open.ts [--queue REBUT] [--reroute] [--apply]
 */
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { route, triagePending } from '@/lib/pipeline/triage';
import { appliedVeracity } from '@/lib/pipeline/fact-check';
import { RESPONSE_WINDOW_DAYS } from '@/lib/queues';
import type { Action } from '@/generated/prisma/client';

const apply = process.argv.includes('--apply');
const reroute = process.argv.includes('--reroute');
const qi = process.argv.indexOf('--queue');
const queue = (qi > 0 ? process.argv[qi + 1] : 'REBUT') as Action;

const items = await prisma.item.findMany({
  where: {
    status: 'TRIAGED', action: queue, closedAt: null, finalAction: null,
    occurredAt: { gte: new Date(Date.now() - RESPONSE_WINDOW_DAYS * 86_400_000) },
  },
  select: { id: true, oneLiner: true, title: true },
  orderBy: { score: 'desc' },
});
console.log(`${items.length} open ${queue} posts${apply ? ', re-triaging' : ' (dry run: --apply to re-triage)'}`);
if (!apply) {
  for (const it of items) console.log(`  ${it.id} ${(it.oneLiner || it.title).slice(0, 110)}`);
  process.exit(0);
}

const ids = items.map((i) => i.id);
if (!reroute) {
  await prisma.item.updateMany({ where: { id: { in: ids } }, data: { status: 'NEW', triageAttempts: 0 } });
  await triagePending(ids, ids.length);
}

const after = await prisma.item.findMany({
  where: { id: { in: ids } },
  include: { factChecks: { where: { status: 'APPLIED' }, orderBy: { createdAt: 'desc' }, take: 1 } },
});
const moves: Record<string, number> = {};
for (const it of after) {
  let action = it.action;
  const fc = it.factChecks[0];
  if (it.status === 'TRIAGED' && (fc || reroute)) {
    const veracity = fc ? appliedVeracity(fc.verdict, it.target) : it.veracity ?? 'UNVERIFIED';
    action = route({ relevance: it.relevance ?? 0, significance: it.significance ?? 0, target: it.target ?? 'OTHER', harm: it.harm ?? 'NONE', veracity, topics: it.topics, stance: it.stance }, { comment: !!it.parentUrl });
    await prisma.item.update({
      where: { id: it.id },
      data: { veracity, action, reviewStatus: action === 'NO_ACTION' ? 'ACCEPTED' : 'PENDING', finalAction: action === 'NO_ACTION' ? 'NO_ACTION' : null },
    });
  }
  await audit(null, 'item.retriage', `item:${it.id}`, { from: queue, to: action, reason: reroute ? 'E205 reroute' : 'E203' });
  const key = `${queue} → ${it.status === 'TRIAGED' ? action : 'not triaged'}`;
  moves[key] = (moves[key] ?? 0) + 1;
  if (action !== queue) console.log(`  ${it.id} → ${action}: ${(it.oneLiner || it.title).slice(0, 100)}`);
}
console.log(moves);
await prisma.$disconnect();
process.exit(0);
