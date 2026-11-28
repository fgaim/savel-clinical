/**
 * Claim clustering. Each claim extracted by triage is matched to a canonical Claim by
 * trigram similarity (pg_trgm); a close enough match becomes an occurrence of that claim,
 * otherwise a new claim is created. A reviewer verdict on a claim is shown on every
 * occurrence, and an approved rebuttal for one occurrence can be reused for all of them.
 */
import { prisma } from '@/lib/prisma';
import { alertResurfaced } from '@/lib/pipeline/resurface';
import { createLogger } from '@/lib/logger';
import type { Veracity } from '@/generated/prisma/client';

const log = createLogger('claims');

/** Same claim: similarity at or above MATCH, or above STORY_MATCH within the same story. */
export const MATCH = 0.45;
export const STORY_MATCH = 0.3;

function normalize(t: string): string {
  return t.replace(/\s+/g, ' ').replace(/^["'“”‘’]+|["'“”‘’.]+$/g, '').trim();
}

const NEGATION_RE = /\b(not|no|never|neither|none|without|false|untrue|fabricated|deny|denies|denied|refuse|refuses|refused|didn't|doesn't|wasn't|weren't|hasn't|haven't|won't|can't|cannot)\b/i;
const ACTORS = ['eritrea', 'ethiopia', 'somalia', 'djibouti', 'sudan', 'tigray', 'tplf', 'endf', 'edf', 'pfdj', 'amhara', 'afar', 'oromia'] as const;

function hasNegation(s: string): boolean {
  return NEGATION_RE.test(s) || /(?:^|\s)(?:ኣይ|አል|لا|لم|لن|ليس)/.test(s);
}

function actorSignature(s: string): string {
  const low = s.toLowerCase();
  return ACTORS.filter((a) => low.includes(a)).join(',');
}

/**
 * Guard against trigram antonym/substitution collisions (e.g. "Badme was awarded to Ethiopia"
 * vs "Badme was awarded to Eritrea", or "Eritrea withdrew" vs "Eritrea did not withdraw").
 */
export function compatibleClaims(a: string, b: string, aVeracity?: Veracity | null, bVeracity?: Veracity | null): boolean {
  const aFalse = aVeracity === 'REFUTED' || aVeracity === 'MISLEADING';
  const bFalse = bVeracity === 'REFUTED' || bVeracity === 'MISLEADING';
  if ((aVeracity === 'SUPPORTED' && bFalse) || (bVeracity === 'SUPPORTED' && aFalse)) return false;
  if (hasNegation(a) !== hasNegation(b)) return false;
  const sigA = actorSignature(a);
  const sigB = actorSignature(b);
  if (sigA && sigB && sigA !== sigB) return false;
  return true;
}

/** Decide whether a candidate is the same claim. Exported for tests. */
export function isMatch(similarity: number, sameStory: boolean): boolean {
  return similarity >= MATCH || (sameStory && similarity >= STORY_MATCH);
}

async function findMatch(text: string, storyKey: string | null, itemVeracity: Veracity | null): Promise<{ id: string; similarity: number } | null> {
  const rows = await prisma.$queryRaw<{ id: string; canonicalText: string; similarity: number; storyKey: string | null; veracity: Veracity | null }[]>`
    SELECT id, "canonicalText", "storyKey", veracity, similarity("canonicalText", ${text})::float AS similarity
    FROM "Claim"
    WHERE "canonicalText" % ${text} AND status <> 'DISMISSED'
    ORDER BY similarity DESC
    LIMIT 8`;
  const best = rows.find((r) => isMatch(r.similarity, !!storyKey && r.storyKey === storyKey) && compatibleClaims(r.canonicalText, text, r.veracity, itemVeracity));
  return best ? { id: best.id, similarity: best.similarity } : null;
}

/** Recompute counts, dates and (unless a reviewer set it) the inherited verdict. */
export async function refreshClaim(claimId: string) {
  const occ = await prisma.claimOccurrence.findMany({
    where: { claimId },
    select: { item: { select: { id: true, sourceId: true, authorHandle: true, platform: true, occurredAt: true, veracity: true } } },
  });
  if (!occ.length) return;
  const items = occ.map((o) => o.item);
  const sources = new Set(items.map((i) => (i.authorHandle ? `${i.platform}:${i.authorHandle}` : i.sourceId ?? i.id)));
  const dates = items.map((i) => i.occurredAt.getTime());
  const tally = new Map<Veracity, number>();
  for (const i of items) if (i.veracity) tally.set(i.veracity, (tally.get(i.veracity) ?? 0) + 1);
  const inherited = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const claim = await prisma.claim.findUniqueOrThrow({ where: { id: claimId }, select: { veracitySetById: true } });
  await prisma.claim.update({
    where: { id: claimId },
    data: {
      occurrenceCount: items.length,
      sourceCount: sources.size,
      firstSeen: new Date(Math.min(...dates)),
      lastSeen: new Date(Math.max(...dates)),
      ...(claim.veracitySetById ? {} : { veracity: inherited }),
    },
  });
}

/** Link an item's extracted claims to canonical claims. Idempotent. */
export async function linkClaims(itemId: string): Promise<number> {
  const item = await prisma.item.findUnique({ where: { id: itemId }, select: { claims: true, storyKey: true, veracity: true, relevance: true } });
  if (!item || (item.relevance ?? 0) < 4 || !item.claims.length) return 0;
  const touched = new Set<string>();
  const seenBefore = new Set<string>(); // existing claims this item newly joins
  for (const raw of item.claims) {
    const text = normalize(raw);
    if (text.length < 12) continue;
    const match = await findMatch(text, item.storyKey, item.veracity);
    const claimId = match?.id ?? (await prisma.claim.create({ data: { canonicalText: text, storyKey: item.storyKey, veracity: item.veracity } })).id;
    const existed = await prisma.claimOccurrence.findUnique({ where: { claimId_itemId: { claimId, itemId } }, select: { itemId: true } });
    if (!existed) {
      await prisma.claimOccurrence.create({ data: { claimId, itemId, text, similarity: match?.similarity ?? 1 } });
      if (match) seenBefore.add(claimId);
    }
    touched.add(claimId);
  }
  for (const id of touched) await refreshClaim(id);
  if (seenBefore.size) await alertResurfaced(itemId, [...seenBefore]);
  return touched.size;
}

/** One-off catch-up for items triaged before claim clustering existed. */
export async function backfillClaims(limit = 1000): Promise<number> {
  const items = await prisma.item.findMany({
    where: { status: 'TRIAGED', relevance: { gte: 4 }, NOT: { claims: { isEmpty: true } }, claimOccurrences: { none: {} } },
    select: { id: true },
    orderBy: { collectedAt: 'asc' },
    take: limit,
  });
  let n = 0;
  for (const it of items) n += await linkClaims(it.id);
  if (items.length) log.info({ items: items.length, links: n }, 'claims backfilled');
  return n;
}
