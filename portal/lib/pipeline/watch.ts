/** Analyst watch topics: standing interests matched against triaged items. */
import { prisma } from '@/lib/prisma';
import type { Pick as PickTag, WatchTopic } from '@/generated/prisma/client';

type Matchable = { title: string; text: string; oneLiner?: string | null; claims?: string[] };

/** First matching topic, MUST topics before CONSIDER ones. Exported for tests. */
export function matchTopic(it: Matchable, topics: Pick<WatchTopic, 'id' | 'terms' | 'tag'>[]): Pick<WatchTopic, 'id' | 'tag'> | null {
  const hay = [it.title, it.text, it.oneLiner ?? '', ...(it.claims ?? [])].join(' \n ').toLowerCase();
  const ordered = [...topics].sort((a, b) => (a.tag === b.tag ? 0 : a.tag === 'MUST' ? -1 : 1));
  for (const t of ordered) {
    if (t.terms.some((term) => term.trim() && hay.includes(term.trim().toLowerCase()))) return { id: t.id, tag: t.tag };
  }
  return null;
}

let cache: { at: number; topics: Pick<WatchTopic, 'id' | 'terms' | 'tag'>[] } | null = null;

/** Active topics, cached for a minute (triage calls this per item). */
export async function activeTopics() {
  if (!cache || Date.now() - cache.at > 60_000) {
    cache = { at: Date.now(), topics: await prisma.watchTopic.findMany({ where: { active: true }, select: { id: true, terms: true, tag: true } }) };
  }
  return cache.topics;
}

export type HitlSignals = { pick?: PickTag | null; watchTag?: PickTag | null };
