/**
 * Narrative radar: how each story (narrative) moves week over week. Computed from the item
 * history, so it carries across weeks without a separate ledger to keep in sync.
 */
import { prisma } from '@/lib/prisma';
import { narrativeCuration, titleOf } from '@/lib/narratives';

export type Trend = 'new' | 'rising' | 'steady' | 'fading';

export type RadarRow = {
  storyKey: string;
  /** The editor's title, else the key in words. */
  title: string;
  weekly: number[]; // relevant items per week, oldest first; last entry is the current week
  sources: number; // independent sources in the current week
  actioned: number; // items needing action (rebut/report/research/push), all weeks
  trend: Trend;
  sample: { id: string; title: string } | null;
  /** Earliest post in the window: where the narrative starts, as far as erena has seen (E146). */
  root: { id: string; title: string; by: string | null; at: Date } | null;
  /** Independent sources over the whole window, and the views platforms report (0 when none do). */
  reach: { sources: number; views: number };
  /** Posts said in the last 48 hours: how fast it is moving now. */
  last48h: number;
};

/** Classify a weekly series. Exported for tests. */
export function trendOf(weekly: number[]): Trend {
  const cur = weekly.at(-1) ?? 0;
  const prev = weekly.at(-2) ?? 0;
  const before = weekly.slice(0, -1).reduce((a, b) => a + b, 0);
  if (before === 0 && cur > 0) return 'new';
  if (cur >= Math.max(2, prev * 1.5)) return 'rising';
  if (cur < prev * 0.5) return 'fading';
  return 'steady';
}

export async function computeRadar(weeks = 8, end = new Date()): Promise<RadarRow[]> {
  const start = new Date(end.getTime() - weeks * 7 * 86_400_000);
  const items = await prisma.item.findMany({
    where: { storyKey: { not: null }, relevance: { gte: 4 }, reviewStatus: { not: 'REJECTED' }, occurredAt: { gte: start, lte: end } },
    select: { id: true, title: true, storyKey: true, occurredAt: true, sourceId: true, authorHandle: true, authorName: true, platform: true, action: true, finalAction: true, score: true, signals: true },
    orderBy: { score: 'desc' },
  });
  // Keys an editor marked "not a narrative" stay off the radar.
  const cur = await narrativeCuration();
  const rows = new Map<string, RadarRow & { curSources: Set<string>; allSources: Set<string> }>();
  const recent = end.getTime() - 48 * 3_600_000;
  for (const it of items) {
    const when = it.occurredAt.getTime();
    const week = Math.min(weeks - 1, Math.floor((when - start.getTime()) / (7 * 86_400_000)));
    const key = it.storyKey!;
    if (cur.hidden.has(key)) continue;
    let r = rows.get(key);
    if (!r) {
      r = { storyKey: key, title: titleOf(key, cur), weekly: Array(weeks).fill(0), sources: 0, actioned: 0, trend: 'steady', sample: { id: it.id, title: it.title }, root: null, reach: { sources: 0, views: 0 }, last48h: 0, curSources: new Set(), allSources: new Set() };
      rows.set(key, r);
    }
    r.weekly[week]++;
    const effAction = it.finalAction ?? it.action;
    if (effAction && effAction !== 'NO_ACTION') r.actioned++;
    const source = it.authorHandle ? `${it.platform}:${it.authorHandle}` : it.sourceId ?? it.id;
    if (week === weeks - 1) r.curSources.add(source);
    r.allSources.add(source);
    const views = Number((it.signals as { views?: unknown } | null)?.views ?? 0);
    if (Number.isFinite(views) && views > 0) r.reach.views += views;
    if (when >= recent) r.last48h++;
    if (!r.root || when < r.root.at.getTime()) r.root = { id: it.id, title: it.title, by: it.authorName ?? it.authorHandle ?? null, at: it.occurredAt };
  }
  return [...rows.values()]
    .map(({ curSources, allSources, ...r }) => ({ ...r, sources: curSources.size, reach: { ...r.reach, sources: allSources.size }, trend: trendOf(r.weekly) }))
    .filter((r) => r.weekly.reduce((a, b) => a + b, 0) >= 2)
    .sort((a, b) => (b.weekly.at(-1)! - a.weekly.at(-1)!) || b.actioned - a.actioned);
}

/** The Narratives list's search and trend filter, shared by the page and its batch actions. */
export function filterRadar(rows: RadarRow[], f: { q?: string; trend?: string }): RadarRow[] {
  const q = f.q?.trim().toLowerCase();
  const matching = q ? rows.filter((r) => r.title.toLowerCase().includes(q) || r.storyKey.includes(q) || r.sample?.title.toLowerCase().includes(q)) : rows;
  return f.trend ? matching.filter((r) => r.trend === f.trend) : matching;
}
