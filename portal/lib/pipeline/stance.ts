/**
 * Stance for older posts (E162). Posts triaged before stance labels existed have none, which
 * leaves actors' stance records empty. This labels only the stance of relevant posts in the
 * window, in small batches, and never touches a post's route or any other label.
 */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { parseJson, LLMUnavailable } from '@/lib/llm';
import { prompt } from '@/lib/prompts';
import { render } from '@/lib/pipeline/triage';
import { refreshAllActorStances, STANCES } from '@/lib/actor-stance';
import { notify } from '@/lib/notify';
import { createLogger } from '@/lib/logger';

const log = createLogger('stance');
const BATCH = 20;
const Labels = z.object({ labels: z.array(z.object({ n: z.number().int(), stance: z.enum(STANCES) })) });

/** Relevant posts in the window still without a stance: what a backfill would label. */
export function unlabelledWhere(days: number) {
  return { relevance: { gte: 4 }, stance: null, status: 'TRIAGED' as const, occurredAt: { gte: new Date(Date.now() - days * 86_400_000) } };
}

export async function backfillStance({ days, userId }: { days: number; userId: string }, onProgress?: (p: { done: number; total: number }) => Promise<unknown>) {
  let labelled = 0, failed = 0;
  const total = await prisma.item.count({ where: unlabelledWhere(days) });
  await onProgress?.({ done: 0, total });
  const skip = new Set<string>(); // posts the model left out: not asked again in this run
  for (;;) {
    const batch = await prisma.item.findMany({
      where: { ...unlabelledWhere(days), id: { notIn: [...skip] } },
      include: { source: { select: { name: true } } },
      orderBy: { occurredAt: 'desc' },
      take: BATCH,
    });
    if (!batch.length) break;
    try {
      const { data } = await parseJson(await prompt('stance.system'), render(batch), Labels, 'stance', 'triage', 4000);
      const got = new Map(data.labels.map((l) => [l.n, l.stance]));
      for (const [n, it] of batch.entries()) {
        const s = got.get(n);
        if (s) { await prisma.item.update({ where: { id: it.id }, data: { stance: s } }); labelled++; } else { skip.add(it.id); failed++; }
      }
    } catch (e) {
      if (e instanceof LLMUnavailable) { log.warn({ labelled }, 'model unavailable; stance backfill stopped'); break; }
      for (const it of batch) skip.add(it.id);
      failed += batch.length;
      log.warn({ err: (e as Error).message }, 'stance batch failed');
    }
    await onProgress?.({ done: labelled + failed, total: Math.max(total, labelled + failed) });
  }
  const actors = await refreshAllActorStances();
  log.info({ labelled, failed, actors }, 'stance backfill done');
  await notify([userId], { type: 'SYSTEM', title: 'Stance labels added to older posts', body: `${labelled} post${labelled === 1 ? '' : 's'} labelled${failed ? `, ${failed} could not be` : ''}. ${actors} actor${actors === 1 ? '' : 's'} now have an up-to-date stance record.`, href: '/entities' });
  return { labelled, failed, actors };
}
