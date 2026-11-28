/**
 * Actor × Narrative heatmap: which actors are driving which narratives over a window. Counts are
 * posts erena collected and judged relevant, by the actor erena linked them to; an actor's identity
 * is only as it publicly states it (lib/entities.ts).
 */
import { prisma } from '@/lib/prisma';
import { narrativeCuration, resolveKeyIn, titleOf, type NarrativeCuration } from '@/lib/narratives';
import type { Action, EntityKind } from '@/generated/prisma/client';

export const HEATMAP_DAYS = [30, 90, 365] as const;
export type HeatmapDays = (typeof HEATMAP_DAYS)[number];

export type HeatCell = { posts: number; rebut: number; flag: number; amplify: number };
export type Heatmap = {
  days: HeatmapDays;
  actors: { id: string; name: string; kind: EntityKind; posts: number }[];
  narratives: { key: string; title: string; posts: number }[];
  /** cells[actorIndex][narrativeIndex] */
  cells: HeatCell[][];
  max: number;
};

export type HeatRow = { entityId: string; storyKey: string; action: Action | null; finalAction: Action | null; n: number };

const empty = (): HeatCell => ({ posts: 0, rebut: 0, flag: 0, amplify: 0 });

/**
 * The grid from grouped counts: merged narrative keys count under the narrative they were merged
 * into, hidden ones not at all; the narratives with the most posts, then the actors with the most
 * posts across them. Exported for tests.
 */
export function heatmapOf(rows: HeatRow[], cur: Pick<NarrativeCuration, 'hidden' | 'mergedInto' | 'titles'>, actorsById: Map<string, { name: string; kind: EntityKind }>, days: HeatmapDays, maxActors = 15, maxNarratives = 12): Heatmap {
  const byPair = new Map<string, HeatCell>();
  const narrativePosts = new Map<string, number>();
  for (const r of rows) {
    if (!actorsById.has(r.entityId)) continue;
    const key = resolveKeyIn(r.storyKey, cur.mergedInto);
    if (cur.hidden.has(key)) continue;
    const cell = byPair.get(`${r.entityId}\n${key}`) ?? empty();
    const act = r.finalAction ?? r.action;
    cell.posts += r.n;
    if (act === 'REBUT') cell.rebut += r.n;
    else if (act === 'FLAG') cell.flag += r.n;
    else if (act === 'AMPLIFY') cell.amplify += r.n;
    byPair.set(`${r.entityId}\n${key}`, cell);
    narrativePosts.set(key, (narrativePosts.get(key) ?? 0) + r.n);
  }
  const narratives = [...narrativePosts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, maxNarratives).map(([key, posts]) => ({ key, title: titleOf(key, cur), posts }));
  const shown = new Set(narratives.map((n) => n.key));
  const actorPosts = new Map<string, number>();
  for (const [pair, cell] of byPair) {
    const [id, key] = pair.split('\n');
    if (shown.has(key)) actorPosts.set(id, (actorPosts.get(id) ?? 0) + cell.posts);
  }
  const actors = [...actorPosts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, maxActors).map(([id, posts]) => ({ id, ...actorsById.get(id)!, posts }));
  const cells = actors.map((a) => narratives.map((n) => byPair.get(`${a.id}\n${n.key}`) ?? empty()));
  return { days, actors, narratives, cells, max: Math.max(0, ...cells.flat().map((c) => c.posts)) };
}

export async function actorNarrativeHeatmap(days: HeatmapDays): Promise<Heatmap> {
  const since = new Date(Date.now() - days * 86_400_000);
  const [grouped, cur] = await Promise.all([
    prisma.item.groupBy({
      by: ['entityId', 'storyKey', 'action', 'finalAction'],
      where: { occurredAt: { gte: since }, relevance: { gte: 4 }, reviewStatus: { not: 'REJECTED' }, entityId: { not: null }, storyKey: { not: null } },
      _count: true,
    }),
    narrativeCuration(),
  ]);
  const ids = [...new Set(grouped.map((g) => g.entityId!))];
  const entities = ids.length ? await prisma.entity.findMany({ where: { id: { in: ids }, status: { not: 'DISMISSED' } }, select: { id: true, displayName: true, kind: true } }) : [];
  const actorsById = new Map(entities.map((e) => [e.id, { name: e.displayName, kind: e.kind }]));
  const rows = grouped.map((g) => ({ entityId: g.entityId!, storyKey: g.storyKey!, action: g.action, finalAction: g.finalAction, n: g._count }));
  return heatmapOf(rows, cur, actorsById, days);
}
