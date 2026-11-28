/**
 * The synopsis shown above a post (E208) for posts triage will not read again: an editor
 * decided them, or they were triaged before synopses existed. Triage writes it for the rest.
 * Only posts with something to summarise: the full text, or collected text of some length (a
 * short snippet is shown whole, and a synopsis of it would only repeat it).
 */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { parseJson, LLMUnavailable } from '@/lib/llm';
import { prompt } from '@/lib/prompts';
import { render } from '@/lib/pipeline/triage';
import { createLogger } from '@/lib/logger';

const log = createLogger('synopsis');

const BATCH = 8;
const SWEEP_LIMIT = 96;
/** Collected text at least this long is worth a synopsis without the full text. */
export const SYNOPSIS_MIN_TEXT = 600;

const Reply = z.object({ synopses: z.array(z.object({ ref: z.number().int(), synopsis: z.string().max(1200) })) });

/** Write synopses for these posts (those still without one). Returns how many were written. */
export async function writeSynopses(ids: string[]): Promise<number> {
  const items = await prisma.item.findMany({
    where: { id: { in: ids }, synopsis: null },
    select: { id: true, platform: true, authorName: true, authorHandle: true, signals: true, analystNote: true, title: true, text: true, body: true, source: { select: { name: true } } },
  });
  let done = 0;
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    const { data } = await parseJson(await prompt('synopsis.system'), render(batch), Reply, 'synopsis', 'triage', 8000);
    for (const r of data.synopses) {
      const it = batch[r.ref];
      const synopsis = r.synopsis.trim();
      if (!it || !synopsis) continue;
      // Only where none was written meanwhile (a triage run may have got there first).
      done += (await prisma.item.updateMany({ where: { id: it.id, synopsis: null }, data: { synopsis } })).count;
    }
  }
  return done;
}

/** Hourly, with the full-text sweep: relevant posts without a synopsis, highest score first. */
export async function sweepSynopses(): Promise<number> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Item"
    WHERE status = 'TRIAGED' AND relevance >= 4 AND synopsis IS NULL
      AND (body IS NOT NULL OR length(text) >= ${SYNOPSIS_MIN_TEXT})
    ORDER BY score DESC
    LIMIT ${SWEEP_LIMIT}`;
  if (!rows.length) return 0;
  try {
    return await writeSynopses(rows.map((r) => r.id));
  } catch (e) {
    if (!(e instanceof LLMUnavailable)) throw e;
    log.warn({ err: e.message }, 'LLM unavailable; synopses resume on the next sweep');
    return 0;
  }
}
