/**
 * Bootstrap runs (E141): a one-off collection of the recent past, separate from the live
 * pipeline. An admin picks a window (up to three months: GDELT's reach) and the sources; a dry
 * run only counts what would come in. A real run:
 *
 *   1. collect: asks the collector for what each source published in the window (Google News
 *      and GDELT week by week; the others as far back as they reach), keeps only posts dated
 *      inside it, and stores them tagged with the run. Posts already known are left as they are.
 *   2. triage: the regular triage takes them after live posts. Their date is when they were said
 *      (Item.occurredAt), so they stay out of today's brief, and past the response window they
 *      get no draft or fact-check (lib/pipeline/triage.ts).
 *   3. enrich: once triaged, an archive weekly digest for each past week, and coordination
 *      detection over the whole window. Claims, stories and entities are linked during triage.
 */
import { prisma } from '@/lib/prisma';
import { canonicalUrl } from '@/lib/ids';
import { createLogger } from '@/lib/logger';
import { enqueueBootstrap, enqueueTriage } from '@/lib/queue';
import { fetchSource, SPACING_MS } from '@/lib/pipeline/collect';
import { ingest } from '@/lib/pipeline/ingest';
import { archiveEnd, buildBrief, BriefSummaryUnavailable } from '@/lib/pipeline/brief';
import { runNetwork } from '@/lib/pipeline/network';
import type { Prisma, Source } from '@/generated/prisma/client';

const log = createLogger('bootstrap');

/** Kinds that can reach into the past (Telegram: one page only, so it is left to live runs). */
export const BOOTSTRAP_KINDS = ['rss', 'gdelt', 'searxng', 'reddit', 'wikipedia', 'youtube', 'openalex'] as const;
/** GDELT keeps about three months; nothing older can be asked for. */
export const MAX_SPAN_DAYS = 90;
const DAY = 86_400_000;
const CHECK_EVERY_MS = 3 * 60_000;
const MAX_ITEMS_PER_CALL = 500;

export type SourceStats = { name: string; kind: string; calls: number; fetched: number; new: number; known: number; error?: string };
export type RunStats = { sources?: Record<string, SourceStats>; digests?: string[]; clusters?: number };

/** Sources that can take part in a run. */
export function bootstrapSources() {
  return prisma.source.findMany({ where: { enabled: true, kind: { in: [...BOOTSTRAP_KINDS] } }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] });
}

/** Week-sized windows for sources that take an exact range (Google News, GDELT); one window otherwise. */
export function windowsFor(source: Pick<Source, 'kind' | 'url'>, since: Date, until: Date): { since: Date; until: Date }[] {
  const weekly = source.kind === 'gdelt' || (source.kind === 'rss' && source.url.includes('news.google.com/rss/search'));
  if (!weekly) return [{ since, until }];
  const out: { since: Date; until: Date }[] = [];
  for (let end = until.getTime(); end > since.getTime(); end -= 7 * DAY) {
    out.push({ since: new Date(Math.max(since.getTime(), end - 7 * DAY)), until: new Date(end) });
  }
  return out;
}

/**
 * The past weeks an archive digest is built for: whole weeks ending at the close of each day,
 * counting back from the day before the window's end, while the week starts inside it.
 */
export function archiveWeeks(since: Date, until: Date): Date[] {
  const ends: Date[] = [];
  const last = new Date(Date.UTC(until.getUTCFullYear(), until.getUTCMonth(), until.getUTCDate() - 1));
  for (let k = 0; ; k++) {
    const end = archiveEnd(new Date(last.getTime() - 7 * k * DAY));
    if (end.getTime() - 7 * DAY + 1 < since.getTime() - DAY) break;
    ends.push(end);
  }
  return ends;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function isCancelled(runId: string) {
  return (await prisma.bootstrapRun.findUniqueOrThrow({ where: { id: runId }, select: { status: true } })).status === 'CANCELLED';
}

async function saveStats(runId: string, stats: RunStats) {
  await prisma.bootstrapRun.update({ where: { id: runId }, data: { stats: stats as Prisma.InputJsonValue } });
}

/** Step 1: fetch every source's windows; store new posts (or, in a dry run, only count them). */
export async function collectRun(runId: string): Promise<void> {
  const run = await prisma.bootstrapRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status !== 'QUEUED') return;
  await prisma.bootstrapRun.update({ where: { id: runId }, data: { status: 'COLLECTING' } });
  const sources = await prisma.source.findMany({ where: { id: { in: run.sourceIds } }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] });
  const stats: RunStats = { sources: {} };
  const seen = new Set<string>(); // within this run, across sources
  // Windows that came back empty with an error (mostly rate limits: GDELT, Reddit) are asked
  // once more after every other source, when the host has had time to cool down.
  const retry: { s: Source; w: { since: Date; until: Date }; st: SourceStats }[] = [];
  const take = async (s: Source, w: { since: Date; until: Date }, st: SourceStats, final: boolean) => {
    const { items, error } = await fetchSource(s, { ...w, maxItems: MAX_ITEMS_PER_CALL });
    st.calls++;
    if (error && !items.length && !final) {
      retry.push({ s, w, st });
      return;
    }
    st.fetched += items.length;
    if (error) st.error = error.slice(0, 300); // a partial result (e.g. bot-walled videos) still counts
    if (run.dryRun) {
      const fresh = items.map((i) => canonicalUrl(i.url)).filter((u) => !seen.has(u) && seen.add(u));
      const known = await prisma.item.count({ where: { canonicalUrl: { in: fresh } } });
      st.known += known;
      st.new += fresh.length - known;
    } else {
      const created = await ingest(items, { sourceId: s.id, bootstrapRunId: runId });
      st.new += created.length;
      st.known += items.length - created.length;
    }
  };
  for (const s of sources) {
    const st: SourceStats = { name: s.name, kind: s.kind, calls: 0, fetched: 0, new: 0, known: 0 };
    stats.sources![s.id] = st;
    for (const w of windowsFor(s, run.since, run.until)) {
      if (await isCancelled(runId)) return;
      await take(s, w, st, false);
      await saveStats(runId, stats);
      await sleep(SPACING_MS[s.kind] ?? 1_000); // same pacing as live runs: these hosts rate-limit bursts
    }
  }
  for (const { s, w, st } of retry) {
    if (await isCancelled(runId)) return;
    await sleep(Math.max(SPACING_MS[s.kind] ?? 1_000, 30_000));
    await take(s, w, st, true);
    await saveStats(runId, stats);
  }
  if (run.dryRun) {
    await prisma.bootstrapRun.update({ where: { id: runId }, data: { status: 'DONE', finishedAt: new Date() } });
    log.info({ runId, sources: sources.length }, 'bootstrap dry run done');
    return;
  }
  await prisma.bootstrapRun.update({ where: { id: runId }, data: { status: 'TRIAGING' } });
  await enqueueTriage({});
  await enqueueBootstrap({ runId, step: 'check' }, CHECK_EVERY_MS);
  log.info({ runId, sources: sources.length }, 'bootstrap collected; waiting for triage');
}

/** Step 2 → 3: once none of the run's posts waits for triage, build the archive and finish. */
export async function checkRun(runId: string): Promise<void> {
  const run = await prisma.bootstrapRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status !== 'TRIAGING') return;
  await prisma.item.updateMany({ where: { bootstrapRunId: runId, status: 'NEW', triageAttempts: { gte: 3 } }, data: { status: 'FAILED' } });
  const waiting = await prisma.item.count({ where: { bootstrapRunId: runId, status: 'NEW' } });
  if (waiting) {
    await enqueueTriage({});
    await enqueueBootstrap({ runId, step: 'check' }, CHECK_EVERY_MS);
    return;
  }
  await prisma.bootstrapRun.update({ where: { id: runId }, data: { status: 'ENRICHING' } });
  const stats = (run.stats ?? {}) as RunStats;
  stats.digests = [];
  for (const end of archiveWeeks(run.since, run.until)) {
    if (await isCancelled(runId)) return;
    // Never replace a digest that went out (or one built before): a week near a live digest is skipped.
    const near = await prisma.brief.count({ where: { kind: 'WEEKLY', date: { gte: new Date(end.getTime() - 4 * DAY), lte: new Date(end.getTime() + 3 * DAY) } } });
    if (near) continue;
    let id: string;
    try {
      id = await buildBrief('WEEKLY', end, { archive: true });
    } catch (e) {
      if (!(e instanceof BriefSummaryUnavailable)) throw e;
      id = await buildBrief('WEEKLY', end, { archive: true, final: true }); // without the summary; Regenerate later
    }
    stats.digests.push(id);
    await saveStats(runId, stats);
  }
  stats.clusters = (await runNetwork({ since: run.since })).clusters;
  await prisma.bootstrapRun.update({ where: { id: runId }, data: { status: 'DONE', finishedAt: new Date(), stats: stats as Prisma.InputJsonValue } });
  log.info({ runId, digests: stats.digests.length, clusters: stats.clusters }, 'bootstrap done');
}

/** Live progress of a run's posts, by triage status and by action. */
export async function runProgress(runId: string) {
  const [byStatus, byAction] = await Promise.all([
    prisma.item.groupBy({ by: ['status'], where: { bootstrapRunId: runId }, _count: true }),
    prisma.item.groupBy({ by: ['action'], where: { bootstrapRunId: runId, status: 'TRIAGED', relevance: { gte: 4 } }, _count: true }),
  ]);
  const status = Object.fromEntries(byStatus.map((r) => [r.status, r._count])) as Record<string, number>;
  const action = Object.fromEntries(byAction.map((r) => [r.action ?? 'NONE', r._count])) as Record<string, number>;
  return { total: Object.values(status).reduce((a, b) => a + b, 0), status, relevant: Object.values(action).reduce((a, b) => a + b, 0), action };
}
