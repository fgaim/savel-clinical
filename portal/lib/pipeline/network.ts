/**
 * Phase 2 network analysis (behavior only).
 *
 * Coordination: pairs of distinct public accounts that (a) post near-duplicate text within
 * DUP_WINDOW_H hours, (b) push the same canonical claim within CLAIM_WINDOW_H hours on at
 * least MIN_SHARED_CLAIMS claims, or (c) join a hashtag burst: MIN_CLUSTER+ accounts using the
 * same uncommon hashtag within HASHTAG_WINDOW_H hours (E159). Pairs are joined into clusters
 * (union-find); clusters of MIN_CLUSTER+ accounts are proposed for review. Nothing is
 * confirmed automatically.
 *
 * Account flags: documented thresholds over a rolling window. Proposed flags need two
 * reviewers to become active and expire at their review-by date unless renewed.
 */
import { prisma } from '@/lib/prisma';
import { createLogger } from '@/lib/logger';
import type { Prisma } from '@/generated/prisma/client';

const log = createLogger('network');

export const DUP_SIMILARITY = 0.8;
export const DUP_WINDOW_H = 6;
export const CLAIM_WINDOW_H = 24;
export const MIN_SHARED_CLAIMS = 2;
export const MIN_CLUSTER = 3;
export const LOOKBACK_DAYS = 14;
export const HASHTAG_WINDOW_H = 6;
/** A hashtag on more than this share of the period's posts is the conversation itself (#Eritrea), not a signal. */
export const HASHTAG_COMMON_SHARE = 0.15;

export const FLAG_RULES = [
  { criterion: 'flags>=3/30d', action: 'FLAG' as const, min: 3, days: 30 },
  { criterion: 'rebuts>=5/30d', action: 'REBUT' as const, min: 5, days: 30 },
];
export const FLAG_REVIEW_DAYS = 90;

type Edge = { a: string; b: string; kind: 'near_duplicate' | 'shared_claim' | 'hashtag_burst'; itemA: string; itemB: string; similarity?: number; claimId?: string; hashtag?: string; gapMinutes: number };

/** Hashtags in a text, lower-cased, in any script (Ge'ez and Arabic included). */
export function hashtags(text: string): string[] {
  return [...new Set([...text.matchAll(/(?:^|[^\p{L}\p{N}_#])#([\p{L}\p{N}_]{2,60})/gu)].map((m) => m[1].toLowerCase()))];
}

type TagPost = { id: string; acct: string; at: number; tags: string[] };

/**
 * Hashtag bursts (pure, for tests): for each uncommon hashtag, a window of HASHTAG_WINDOW_H hours
 * in which MIN_CLUSTER+ distinct accounts used it. Each account in a burst is linked to the
 * account that used the tag just before it, which keeps the evidence readable.
 */
export function hashtagBurstEdges(posts: TagPost[]): Edge[] {
  const byTag = new Map<string, TagPost[]>();
  for (const p of posts) for (const t of p.tags) byTag.set(t, [...(byTag.get(t) ?? []), p]);
  const edges: Edge[] = [];
  const windowMs = HASHTAG_WINDOW_H * 3_600_000;
  for (const [tag, list] of byTag) {
    if (list.length > Math.max(MIN_CLUSTER, posts.length * HASHTAG_COMMON_SHARE)) continue;
    const sorted = [...list].sort((x, y) => x.at - y.at);
    const linked = new Set<string>();
    for (let i = 0; i < sorted.length; i++) {
      const win = sorted.filter((p) => p.at >= sorted[i].at && p.at - sorted[i].at <= windowMs);
      if (new Set(win.map((p) => p.acct)).size < MIN_CLUSTER) continue;
      // First post of each account in the window, in time order.
      const firsts = win.filter((p, k) => win.findIndex((q) => q.acct === p.acct) === k);
      for (let k = 1; k < firsts.length; k++) {
        const [a, b] = [firsts[k - 1], firsts[k]];
        const key = [a.id, b.id].join('|');
        if (linked.has(key)) continue;
        linked.add(key);
        edges.push({ a: a.acct, b: b.acct, kind: 'hashtag_burst', itemA: a.id, itemB: b.id, hashtag: tag, gapMinutes: Math.round((b.at - a.at) / 60_000) });
      }
    }
  }
  return edges;
}

/** Union-find clustering of account pairs. Exported for tests. */
export function clusterPairs(edges: { a: string; b: string }[], minSize = MIN_CLUSTER): string[][] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) ?? x;
    if (p === x) { parent.set(x, x); return x; }
    const r = find(p);
    parent.set(x, r);
    return r;
  };
  for (const { a, b } of edges) {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const groups = new Map<string, string[]>();
  for (const x of parent.keys()) {
    const r = find(x);
    groups.set(r, [...(groups.get(r) ?? []), x]);
  }
  return [...groups.values()].filter((g) => g.length >= minSize).map((g) => g.sort());
}

const acct = (platform: string, handle: string) => `${platform}:${handle}`;

/** Coordination among posts said since `since` (default: the last LOOKBACK_DAYS; a bootstrap run passes its own start). */
export async function detectCoordination(since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000)): Promise<{ clusters: number; pairs: number; posts: number }> {
  const dup = await prisma.$queryRaw<{ a_id: string; b_id: string; a_acct: string; b_acct: string; sim: number; gap: number }[]>`
    SELECT a.id AS a_id, b.id AS b_id, a.platform || ':' || a."authorHandle" AS a_acct, b.platform || ':' || b."authorHandle" AS b_acct,
           similarity(a.text, b.text)::float AS sim,
           abs(extract(epoch FROM (a."occurredAt" - b."occurredAt")) / 60)::float AS gap
    FROM "Item" a
    JOIN "Item" b ON a.id < b.id AND a.platform = b.platform AND lower(a."authorHandle") <> lower(b."authorHandle")
    WHERE a."authorHandle" IS NOT NULL AND b."authorHandle" IS NOT NULL
      AND a."occurredAt" >= ${since} AND b."occurredAt" >= ${since}
      AND a.relevance >= 4 AND b.relevance >= 4
      AND a."reviewStatus" <> 'REJECTED' AND b."reviewStatus" <> 'REJECTED'
      AND COALESCE(a."finalAction", a.action) IN ('REBUT', 'FLAG')
      AND COALESCE(b."finalAction", b.action) IN ('REBUT', 'FLAG')
      AND length(a.text) >= 60 AND length(b.text) >= 60
      AND abs(extract(epoch FROM (a."occurredAt" - b."occurredAt"))) <= ${DUP_WINDOW_H * 3600}
      AND similarity(a.text, b.text) >= ${DUP_SIMILARITY}`;
  const shared = await prisma.$queryRaw<{ a_id: string; b_id: string; a_acct: string; b_acct: string; claim: string; gap: number }[]>`
    SELECT a."itemId" AS a_id, b."itemId" AS b_id, ia.platform || ':' || ia."authorHandle" AS a_acct, ib.platform || ':' || ib."authorHandle" AS b_acct, a."claimId" AS claim,
           abs(extract(epoch FROM (ia."occurredAt" - ib."occurredAt")) / 60)::float AS gap
    FROM "ClaimOccurrence" a
    JOIN "ClaimOccurrence" b ON a."claimId" = b."claimId" AND a."itemId" < b."itemId"
    JOIN "Item" ia ON ia.id = a."itemId"
    JOIN "Item" ib ON ib.id = b."itemId"
    WHERE ia."authorHandle" IS NOT NULL AND ib."authorHandle" IS NOT NULL
      AND (ia.platform <> ib.platform OR lower(ia."authorHandle") <> lower(ib."authorHandle"))
      AND ia."occurredAt" >= ${since} AND ib."occurredAt" >= ${since}
      AND ia."reviewStatus" <> 'REJECTED' AND ib."reviewStatus" <> 'REJECTED'
      AND COALESCE(ia."finalAction", ia.action) IN ('REBUT', 'FLAG')
      AND COALESCE(ib."finalAction", ib.action) IN ('REBUT', 'FLAG')
      AND abs(extract(epoch FROM (ia."occurredAt" - ib."occurredAt"))) <= ${CLAIM_WINDOW_H * 3600}`;

  const edges: Edge[] = dup.map((d) => ({ a: d.a_acct, b: d.b_acct, kind: 'near_duplicate', itemA: d.a_id, itemB: d.b_id, similarity: d.sim, gapMinutes: Math.round(d.gap) }));
  // Shared claims count only when a pair shares at least MIN_SHARED_CLAIMS distinct claims.
  const byPair = new Map<string, typeof shared>();
  for (const s of shared) {
    const k = [s.a_acct, s.b_acct].sort().join('|');
    byPair.set(k, [...(byPair.get(k) ?? []), s]);
  }
  for (const rows of byPair.values()) {
    if (new Set(rows.map((r) => r.claim)).size < MIN_SHARED_CLAIMS) continue;
    for (const r of rows) edges.push({ a: r.a_acct, b: r.b_acct, kind: 'shared_claim', itemA: r.a_id, itemB: r.b_id, claimId: r.claim, gapMinutes: Math.round(r.gap) });
  }

  // Hashtag bursts among the same kind of posts (hostile, relevant, said in the period).
  const tagged = await prisma.item.findMany({
    where: {
      occurredAt: { gte: since }, authorHandle: { not: null }, relevance: { gte: 4 }, reviewStatus: { not: 'REJECTED' },
      OR: [{ finalAction: { in: ['REBUT', 'FLAG'] } }, { finalAction: null, action: { in: ['REBUT', 'FLAG'] } }],
    },
    select: { id: true, platform: true, authorHandle: true, occurredAt: true, title: true, text: true },
  });
  edges.push(...hashtagBurstEdges(tagged.map((t) => ({ id: t.id, acct: acct(t.platform, t.authorHandle!), at: t.occurredAt.getTime(), tags: hashtags(`${t.title} ${t.text}`) }))));

  const clusters = clusterPairs(edges);
  for (const members of clusters) {
    const set = new Set(members);
    const ev = edges.filter((e) => set.has(e.a) && set.has(e.b));
    const itemIds = [...new Set(ev.flatMap((e) => [e.itemA, e.itemB]))];
    const kinds = new Set(ev.map((e) => e.kind));
    const times = await prisma.item.findMany({ where: { id: { in: itemIds } }, select: { occurredAt: true } });
    const ts = times.map((t) => t.occurredAt.getTime());
    const data = {
      method: kinds.size > 1 ? 'combined' : [...kinds][0],
      members: members.map((m) => ({ platform: m.split(':')[0], handle: m.slice(m.indexOf(':') + 1) })) as Prisma.InputJsonValue,
      memberCount: members.length,
      itemIds,
      evidence: ev.slice(0, 200) as unknown as Prisma.InputJsonValue,
      // A shared hashtag is the weakest signal: it counts half.
      score: Math.round((members.length * 2 + ev.filter((e) => e.kind !== 'hashtag_burst').length + ev.filter((e) => e.kind === 'hashtag_burst').length / 2 + (kinds.has('near_duplicate') ? 3 : 0)) * 10) / 10,
      firstSeen: new Date(Math.min(...ts)),
      lastSeen: new Date(Math.max(...ts)),
    };
    await prisma.coordinationCluster.upsert({ where: { key: members.join(',') }, create: { key: members.join(','), ...data }, update: data });
  }
  log.info({ edges: edges.length, clusters: clusters.length, posts: tagged.length }, 'coordination detection');
  return { clusters: clusters.length, pairs: edges.length, posts: tagged.length };
}

/**
 * Relevant rebut/flag social posts in the period without an author handle: no criterion can compare
 * them. Articles (web, Substack, Medium) are left out: they come from outlets, not accounts.
 */
async function postsWithoutHandle(since: Date): Promise<number> {
  return prisma.item.count({
    where: {
      occurredAt: { gte: since }, authorHandle: null, platform: { notIn: ['web', 'substack', 'medium'] }, relevance: { gte: 4 }, reviewStatus: { not: 'REJECTED' },
      OR: [{ finalAction: { in: ['REBUT', 'FLAG'] } }, { finalAction: null, action: { in: ['REBUT', 'FLAG'] } }],
    },
  });
}

/**
 * A network analysis run, recorded (NetworkRun) so the Network page can say when it last ran and
 * what it found, including nothing. `startedById`: the editor who pressed Run now; none for the schedule.
 */
export async function runNetwork(opts: { since?: Date; startedById?: string } = {}): Promise<{ clusters: number; flags: number }> {
  const since = opts.since ?? new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
  const run = await prisma.networkRun.create({ data: { since, startedById: opts.startedById } });
  try {
    const found = await detectCoordination(since);
    const flags = await proposeFlags();
    const noHandle = await postsWithoutHandle(since);
    await prisma.networkRun.update({ where: { id: run.id }, data: { status: 'DONE', ...found, flags, noHandle, finishedAt: new Date() } });
    return { clusters: found.clusters, flags };
  } catch (e) {
    await prisma.networkRun.update({ where: { id: run.id }, data: { status: 'FAILED', error: (e as Error).message.slice(0, 500), finishedAt: new Date() } });
    throw e;
  }
}

/** Propose flags for accounts meeting a documented threshold; expire stale ones. */
export async function proposeFlags(): Promise<number> {
  await prisma.accountFlag.updateMany({ where: { status: 'ACTIVE', reviewBy: { lt: new Date() } }, data: { status: 'EXPIRED' } });
  let n = 0;
  for (const rule of FLAG_RULES) {
    const since = new Date(Date.now() - rule.days * 86_400_000);
    const rows = await prisma.item.groupBy({
      by: ['platform', 'authorHandle'],
      where: { authorHandle: { not: null }, occurredAt: { gte: since }, OR: [{ finalAction: rule.action }, { finalAction: null, action: rule.action }] },
      _count: true,
      having: { authorHandle: { _count: { gte: rule.min } } },
    });
    for (const r of rows) {
      if (!r.authorHandle) continue;
      const items = await prisma.item.findMany({ where: { platform: r.platform, authorHandle: r.authorHandle, occurredAt: { gte: since }, OR: [{ finalAction: rule.action }, { finalAction: null, action: rule.action }] }, select: { id: true, entityId: true } });
      const existing = await prisma.accountFlag.findUnique({ where: { platform_handle_criterion: { platform: r.platform, handle: r.authorHandle, criterion: rule.criterion } } });
      if (existing && existing.status === 'CLEARED') continue; // a reviewer already cleared it
      await prisma.accountFlag.upsert({
        where: { platform_handle_criterion: { platform: r.platform, handle: r.authorHandle, criterion: rule.criterion } },
        create: { platform: r.platform, handle: r.authorHandle, criterion: rule.criterion, entityId: items.find((i) => i.entityId)?.entityId, evidenceIds: items.map((i) => i.id), reviewBy: new Date(Date.now() + FLAG_REVIEW_DAYS * 86_400_000) },
        update: { evidenceIds: items.map((i) => i.id), ...(existing?.status === 'EXPIRED' ? { status: 'PROPOSED', approvals: [] } : {}) },
      });
      n++;
    }
  }
  log.info({ flags: n }, 'flag proposals');
  return n;
}
