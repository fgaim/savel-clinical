/**
 * An actor's stance toward Eritrea (E162), from its own relevant posts: what it posts, not who
 * it is. Code decides the label from the post labels (prompts label; code decides), and the
 * thresholds are deliberately conservative because the label sits on a person or body:
 *   - fewer than MIN_POSTS labelled posts in the window: no label ("not enough posts");
 *   - HOSTILE needs at least half the posts and at least MIN_SIDE of them hostile;
 *   - SUPPORTIVE likewise;
 *   - otherwise mostly critical-or-hostile is CRITICAL (criticism is never HOSTILE on its own);
 *   - anything else is NEUTRAL.
 * An editor can set the label by hand with a reason; that wins, and the computed one stays visible.
 */
import { prisma } from '@/lib/prisma';
import { Prisma, type Stance } from '@/generated/prisma/client';

export const STANCE_WINDOW_DAYS = 90;
export const MIN_POSTS = 5;
export const MIN_SIDE = 3;
export const STANCES = ['HOSTILE', 'CRITICAL', 'NEUTRAL', 'SUPPORTIVE'] as const;

export type StanceCounts = Partial<Record<Stance, number>>;

export function actorStance(c: StanceCounts): Stance | null {
  const h = c.HOSTILE ?? 0, cr = c.CRITICAL ?? 0, n = c.NEUTRAL ?? 0, s = c.SUPPORTIVE ?? 0;
  const total = h + cr + n + s;
  if (total < MIN_POSTS) return null;
  if (h >= MIN_SIDE && h / total >= 0.5) return 'HOSTILE';
  if (s >= MIN_SIDE && s / total >= 0.5) return 'SUPPORTIVE';
  if ((h + cr) / total >= 0.5) return 'CRITICAL';
  return 'NEUTRAL';
}

/** The label to show and filter by: an editor's, else the one from its posts. */
export function effectiveStance(e: { stance: Stance | null; postStance: Stance | null }): Stance | null {
  return e.stance ?? e.postStance;
}

/** Actors whose shown label is this stance. */
export function stanceWhere(s: Stance): Prisma.EntityWhereInput {
  return { OR: [{ stance: s }, { stance: null, postStance: s }] };
}

const since = () => new Date(Date.now() - STANCE_WINDOW_DAYS * 86_400_000);

/** Recount one actor's posts and store its label. */
export async function refreshActorStance(entityId: string): Promise<void> {
  const rows = await prisma.item.groupBy({ by: ['stance'], where: { entityId, relevance: { gte: 4 }, stance: { not: null }, occurredAt: { gte: since() } }, _count: true });
  const counts: StanceCounts = Object.fromEntries(rows.map((r) => [r.stance as Stance, r._count]));
  await prisma.entity.updateMany({ where: { id: entityId }, data: { postStance: actorStance(counts), postStanceCounts: counts, postStanceAt: new Date() } });
}

/** Recount every actor with posts (the 6-hourly network job), so labels age out with the window. */
export async function refreshAllActorStances(): Promise<number> {
  const rows = await prisma.item.groupBy({ by: ['entityId', 'stance'], where: { entityId: { not: null }, relevance: { gte: 4 }, stance: { not: null }, occurredAt: { gte: since() } }, _count: true });
  const by = new Map<string, StanceCounts>();
  for (const r of rows) {
    const c = by.get(r.entityId!) ?? {};
    c[r.stance as Stance] = r._count;
    by.set(r.entityId!, c);
  }
  const now = new Date();
  // Actors that had a label but no longer have any posts in the window lose it.
  await prisma.entity.updateMany({ where: { id: { notIn: [...by.keys()] }, postStanceAt: { not: null } }, data: { postStance: null, postStanceCounts: Prisma.DbNull, postStanceAt: null } });
  for (const [id, counts] of by) await prisma.entity.updateMany({ where: { id }, data: { postStance: actorStance(counts), postStanceCounts: counts, postStanceAt: now } });
  return by.size;
}
