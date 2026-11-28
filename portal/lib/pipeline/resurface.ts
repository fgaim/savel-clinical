/**
 * A claim the team already answered, seen again. Repeat narratives are the norm: when a new post
 * carries a claim that has an accepted fact-check (refuted or misleading), an approved or posted
 * rebuttal, or a published fact-check, the people who did that work hear about it, and the post's
 * page points to the earlier answer so it can be reused in minutes.
 *
 * Recent posts only (an old post found by a backfill is not a resurfacing), and one alert per claim
 * per RESURFACE_QUIET_HOURS, so a claim going viral does not flood anyone.
 */
import { prisma } from '@/lib/prisma';
import { notify } from '@/lib/notify';
import { createLogger } from '@/lib/logger';

const log = createLogger('resurface');

export const RESURFACE_QUIET_HOURS = 24;
const RECENT_DAYS = 7;

export type PriorAnswer = {
  claimId: string;
  claimText: string;
  factCheck: { itemId: string; verdict: string } | null;
  rebuttals: { itemId: string; count: number } | null;
  publication: { slug: string; title: string } | null;
};

/** Earlier answers to these claims, from items other than `itemId`. */
export async function priorAnswers(claimIds: string[], itemId: string): Promise<PriorAnswer[]> {
  if (!claimIds.length) return [];
  const claims = await prisma.claim.findMany({
    where: { id: { in: claimIds } },
    select: { id: true, canonicalText: true, occurrences: { where: { itemId: { not: itemId } }, select: { itemId: true } } },
  });
  const otherItems = [...new Set(claims.flatMap((c) => c.occurrences.map((o) => o.itemId)))];
  const [factChecks, drafts, pubs] = await Promise.all([
    otherItems.length
      ? prisma.factCheck.findMany({ where: { itemId: { in: otherItems }, status: 'ACCEPTED', verdict: { in: ['REFUTED', 'MISLEADING'] } }, select: { itemId: true, verdict: true }, orderBy: { reviewedAt: 'desc' } })
      : [],
    otherItems.length
      ? prisma.draft.findMany({ where: { itemId: { in: otherItems }, status: { in: ['APPROVED', 'USED'] }, kind: { notIn: ['PLATFORM_REPORT', 'TRANSLATION'] } }, select: { itemId: true }, orderBy: { updatedAt: 'desc' } })
      : [],
    prisma.publication.findMany({ where: { claimId: { in: claimIds }, status: 'PUBLISHED' }, select: { claimId: true, slug: true, title: true }, orderBy: { publishedAt: 'desc' } }),
  ]);
  const out: PriorAnswer[] = [];
  for (const c of claims) {
    const items = new Set(c.occurrences.map((o) => o.itemId));
    const fc = factChecks.find((f) => items.has(f.itemId));
    const ds = drafts.filter((d) => items.has(d.itemId));
    const pub = pubs.find((p) => p.claimId === c.id);
    if (!fc && !ds.length && !pub) continue;
    out.push({
      claimId: c.id,
      claimText: c.canonicalText,
      factCheck: fc ? { itemId: fc.itemId, verdict: fc.verdict } : null,
      rebuttals: ds.length ? { itemId: ds[0].itemId, count: ds.length } : null,
      publication: pub ? { slug: pub.slug, title: pub.title } : null,
    });
  }
  return out;
}

/** The people who answered: fact-check reviewers, rebuttal authors and approvers, and those following those items. */
async function answerers(claimId: string, exceptItemId: string): Promise<string[]> {
  const items = (await prisma.claimOccurrence.findMany({ where: { claimId, itemId: { not: exceptItemId } }, select: { itemId: true } })).map((o) => o.itemId);
  if (!items.length) return [];
  const [fcs, drafts, assignees, commenters] = await Promise.all([
    prisma.factCheck.findMany({ where: { itemId: { in: items }, status: 'ACCEPTED' }, select: { reviewedById: true } }),
    prisma.draft.findMany({ where: { itemId: { in: items }, status: { in: ['APPROVED', 'USED'] } }, select: { createdById: true, updatedById: true } }),
    prisma.itemAssignee.findMany({ where: { itemId: { in: items } }, select: { userId: true } }),
    prisma.comment.findMany({ where: { itemId: { in: items }, deletedAt: null }, select: { authorId: true }, distinct: ['authorId'] }),
  ]);
  return [...new Set([
    ...fcs.map((f) => f.reviewedById), ...drafts.flatMap((d) => [d.createdById, d.updatedById]),
    ...assignees.map((a) => a.userId), ...commenters.map((c) => c.authorId),
  ].filter((x): x is string => !!x))];
}

/** Alert on the claims of a newly triaged item that were answered before. Never throws. */
export async function alertResurfaced(itemId: string, claimIds: string[]): Promise<number> {
  try {
    const item = await prisma.item.findUnique({ where: { id: itemId }, select: { occurredAt: true, title: true, oneLiner: true, authorName: true, platform: true } });
    if (!item || Date.now() - item.occurredAt.getTime() > RECENT_DAYS * 86_400_000) return 0;
    const answers = await priorAnswers(claimIds, itemId);
    let sent = 0;
    for (const a of answers) {
      // Claim the alert slot first, so two items triaged together alert once.
      const quietSince = new Date(Date.now() - RESURFACE_QUIET_HOURS * 3_600_000);
      const { count } = await prisma.claim.updateMany({
        where: { id: a.claimId, OR: [{ resurfacedAlertAt: null }, { resurfacedAlertAt: { lt: quietSince } }] },
        data: { resurfacedAlertAt: new Date() },
      });
      if (!count) continue;
      let to = await answerers(a.claimId, itemId);
      if (!to.length) to = (await prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['EDITOR', 'ADMIN'] } }, select: { id: true } })).map((u) => u.id);
      const answered = [a.factCheck && `fact-check (${a.factCheck.verdict.toLowerCase()})`, a.rebuttals && `${a.rebuttals.count} approved rebuttal${a.rebuttals.count === 1 ? '' : 's'}`, a.publication && 'a published fact-check'].filter(Boolean).join(', ');
      sent += await notify(to, {
        type: 'CLAIM_RESURFACED',
        title: 'An answered claim is back',
        body: `“${a.claimText.slice(0, 160)}” appeared again${item.authorName ? ` (${item.authorName}, ${item.platform.toLowerCase()})` : ''}. Already answered: ${answered}. Reuse it.`,
        href: `/items/${itemId}`,
      });
    }
    return sent;
  } catch (e) {
    log.warn({ err: (e as Error).message, itemId }, 'resurfacing alert failed');
    return 0;
  }
}
