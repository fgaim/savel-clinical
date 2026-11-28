import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { createLogger } from '@/lib/logger';
import { ingest, type RawItem } from '@/lib/pipeline/ingest';
import type { Source } from '@/generated/prisma/client';

const log = createLogger('collect');

/**
 * One call to the collector sidecar for a source. `window` asks for what was published in a
 * past range (bootstrap runs) instead of the latest posts.
 */
export async function fetchSource(
  source: Pick<Source, 'kind' | 'url' | 'params' | 'maxItems' | 'maxAgeDays'>,
  window?: { since: Date; until: Date; maxItems?: number },
): Promise<{ items: RawItem[]; error?: string }> {
  try {
    const res = await fetch(`${config.collectorUrl()}/collect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: source.kind, url: source.url, params: source.params, max_items: window?.maxItems ?? source.maxItems, max_age_days: source.maxAgeDays,
        ...(window ? { since: window.since.toISOString(), until: window.until.toISOString() } : {}),
      }),
      signal: AbortSignal.timeout(15 * 60_000),
    });
    const body = (await res.json()) as { items?: RawItem[]; error?: string | null };
    const error = body.error ?? (res.ok ? undefined : `collector HTTP ${res.status}`);
    return { items: body.items ?? [], error };
  } catch (e) {
    return { items: [], error: (e as Error).message };
  }
}

/** Run one source through the collector sidecar and record its health. */
export async function runSource(sourceId: string): Promise<{ fetched: number; created: string[]; error?: string }> {
  const source = await prisma.source.findUniqueOrThrow({ where: { id: sourceId } });
  const { items, error } = await fetchSource(source);

  const created = items.length ? await ingest(items, { sourceId }) : [];
  const now = new Date();
  await prisma.source.update({
    where: { id: sourceId },
    data: error
      ? { lastRunAt: now, lastCount: items.length, lastError: error.slice(0, 500), consecutiveFailures: { increment: 1 } }
      : { lastRunAt: now, lastOkAt: now, lastCount: items.length, lastError: null, consecutiveFailures: 0 },
  });
  log.info({ sourceId, fetched: items.length, created: created.length, error }, 'source run');
  return { fetched: items.length, created, error };
}

/** Hosts that rate-limit bursts: runs of the same kind are spaced this far apart. */
export const SPACING_MS: Record<string, number> = { reddit: 20_000, gdelt: 10_000, youtube: 30_000, searxng: 5_000 };

/** Sources whose interval has elapsed, with a start delay that spaces same-host runs. */
export async function dueSources(): Promise<{ id: string; delayMs: number }[]> {
  const sources = await prisma.source.findMany({ where: { enabled: true }, select: { id: true, kind: true, lastRunAt: true, intervalMinutes: true } });
  const now = Date.now();
  const seen: Record<string, number> = {};
  return sources
    .filter((s) => !s.lastRunAt || now - s.lastRunAt.getTime() >= s.intervalMinutes * 60_000)
    .map((s) => {
      const n = (seen[s.kind] = (seen[s.kind] ?? -1) + 1);
      return { id: s.id, delayMs: n * (SPACING_MS[s.kind] ?? 0) };
    });
}
