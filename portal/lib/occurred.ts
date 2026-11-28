/**
 * When a post was said, as erena dates it (Item.occurredAt): the publication date when it is
 * plausible, else the time it was collected. Plausible means from 2000 on and no more than a
 * day after collection (later is a feed error); a few hours ahead is clock skew and is clamped
 * to the collection time. The migration that added the column backfills with the same rule.
 */
const EARLIEST = Date.UTC(2000, 0, 1);
const SKEW_MS = 86_400_000;

export function occurredAt(published: Date | null | undefined, collected: Date): Date {
  if (!published || Number.isNaN(published.getTime())) return collected;
  const t = published.getTime();
  if (t < EARLIEST || t > collected.getTime() + SKEW_MS) return collected;
  return t > collected.getTime() ? collected : published;
}
