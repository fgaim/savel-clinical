/**
 * Narrative curation (E151). Triage names the story each relevant post belongs to (Item.storyKey,
 * a kebab-case key the model writes). Editors fix what the model gets wrong: a better title, two
 * keys that are one narrative (merge), or a key that is not a narrative at all (a newspaper's
 * daily edition, a programme episode). Only keys an editor touched have a Narrative row.
 */
import { prisma } from '@/lib/prisma';
import { storyTitle } from '@/lib/story';

export type NarrativeCuration = { titles: Map<string, string>; hidden: Set<string>; mergedInto: Map<string, string> };

/** Every curated key: its title, whether it is hidden ("not a narrative") and where it was merged. */
export async function narrativeCuration(): Promise<NarrativeCuration> {
  const rows = await prisma.narrative.findMany({ select: { key: true, title: true, status: true, mergedInto: true } });
  return {
    titles: new Map(rows.filter((r) => r.title).map((r) => [r.key, r.title!])),
    hidden: new Set(rows.filter((r) => r.status === 'NOT_NARRATIVE').map((r) => r.key)),
    mergedInto: new Map(rows.filter((r) => r.mergedInto).map((r) => [r.key, r.mergedInto!])),
  };
}

/** A key's title: the editor's, else the key in words. */
export function titleOf(key: string, c?: Pick<NarrativeCuration, 'titles'>): string {
  return c?.titles.get(key) ?? storyTitle(key);
}

/** resolveStoryKey on a loaded curation: follows merges (at most five steps, so a cycle cannot loop). */
export function resolveKeyIn(key: string, mergedInto: Map<string, string>): string {
  let k = key;
  for (let i = 0; i < 5; i++) {
    const next = mergedInto.get(k);
    if (!next || next === k) break;
    k = next;
  }
  return k;
}

/** Where a key the model wrote belongs now: a merged key resolves to the narrative it was merged into. */
export async function resolveStoryKey(key: string | null): Promise<string | null> {
  let k = key;
  for (let i = 0; k && i < 5; i++) {
    const row = await prisma.narrative.findUnique({ where: { key: k }, select: { mergedInto: true } });
    if (!row?.mergedInto) break;
    k = row.mergedInto;
  }
  return k;
}

/**
 * Merge `source` into `target`: posts and claims move over; the source keeps a row pointing at
 * the target, so later posts under the old key are filed under the target; keys merged into the
 * source before follow along. One transaction. Returns how many posts moved.
 */
export async function mergeNarratives(source: string, target: string, userId: string): Promise<number> {
  if (source === target) throw new Error('A narrative cannot be merged into itself.');
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.item.updateMany({ where: { storyKey: source }, data: { storyKey: target } });
    await tx.claim.updateMany({ where: { storyKey: source }, data: { storyKey: target } });
    await tx.narrative.updateMany({ where: { mergedInto: source }, data: { mergedInto: target, updatedById: userId } });
    await tx.narrative.upsert({ where: { key: source }, create: { key: source, mergedInto: target, updatedById: userId }, update: { mergedInto: target, status: 'ACTIVE', updatedById: userId } });
    await tx.narrative.upsert({ where: { key: target }, create: { key: target, updatedById: userId }, update: { status: 'ACTIVE', mergedInto: null, updatedById: userId } });
    return count;
  });
}

const STOP = new Set(['eritrea', 'eritrean', 'ethiopia', 'ethiopian', 'and', 'the', 'of', 'on', 'in', 'to', 'for', 'with', 'news', 'report', 'reports']);
/** The distinctive words of a key (no country names or filler). */
export const distinctWords = (key: string) => new Set(key.split('-').filter((w) => w.length >= 3 && !STOP.has(w)));
const words = distinctWords;

/** How alike two keys are (shared distinctive words over all of them, 0-1). Exported for tests. */
export function keySimilarity(a: string, b: string): number {
  const [x, y] = [words(a), words(b)];
  if (!x.size || !y.size) return 0;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / new Set([...x, ...y]).size;
}
