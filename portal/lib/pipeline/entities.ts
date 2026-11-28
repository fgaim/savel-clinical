/**
 * Entity registry proposals. An entity is proposed when it authors or publishes an item
 * routed to Rebut, Flag or Amplify, and a reviewer confirms it in the Portal.
 *
 * Identity comes only from what is publicly stated in the item (byline, channel, outlet,
 * account name). We never infer who is behind a pseudonymous account, and an account is
 * linked to a person only through a link that person published (added by a reviewer).
 */
import { prisma } from '@/lib/prisma';
import { normName } from '@/lib/entities';
import { handleFromPostUrl } from '@/lib/accounts';
import type { EntityKind } from '@/generated/prisma/client';

type AuthorKind = EntityKind | 'NONE';

/**
 * `propose: false` only attaches the post to an actor already known by its account or name
 * (posts that were not routed still count towards an actor's record); it never creates one.
 */
export async function proposeEntity(itemId: string, authorKind: AuthorKind, statedAuthor: string, { propose = true } = {}) {
  const item = await prisma.item.findUnique({ where: { id: itemId }, select: { entityId: true, platform: true, authorName: true, authorHandle: true, url: true } });
  if (!item || item.entityId) return;

  const handle = item.authorHandle?.trim() || handleFromPostUrl(item.platform, item.url) || undefined;
  // On Wikipedia the author is the editor account, never the site itself.
  const stated = item.platform === 'wikipedia' ? '' : clean(statedAuthor) || clean(item.authorName);
  const name = stated;

  // 1. A known public account on this platform. An actor marked "not an actor" stays that way:
  //    its accounts and names are never linked or proposed again.
  if (handle) {
    const acct = await prisma.entityAccount.findUnique({ where: { platform_handle: { platform: item.platform, handle } }, include: { entity: { select: { status: true } } } });
    if (acct) {
      if (acct.entity.status !== 'DISMISSED') await prisma.item.update({ where: { id: itemId }, data: { entityId: acct.entityId } });
      return;
    }
  }

  // 2. A known actor by any of its names (a rename or merge keeps the old ones as aliases).
  if (name) {
    const ent = await prisma.entity.findFirst({ where: { aliases: { has: normName(name) } }, orderBy: { createdAt: 'asc' } });
    if (ent?.status === 'DISMISSED') return;
    if (ent) {
      await prisma.item.update({ where: { id: itemId }, data: { entityId: ent.id } });
      if (handle) await prisma.entityAccount.upsert({ where: { platform_handle: { platform: item.platform, handle } }, create: { entityId: ent.id, platform: item.platform, handle, publicUrl: null }, update: {} });
      return;
    }
  }

  if (!propose || (!name && !handle)) return;
  const kind: EntityKind = authorKind === 'NONE' ? (handle ? 'ACCOUNT' : 'OUTLET') : authorKind;
  const ent = await prisma.entity.create({
    data: {
      kind,
      displayName: name || handle!,
      aliases: [normName(name || handle!)],
      status: 'PROPOSED',
      accounts: handle ? { create: { platform: item.platform, handle } } : undefined,
      attributes: name ? { create: { field: 'stated_name', value: name, sourceUrl: item.url } } : undefined,
    },
  });
  await prisma.item.update({ where: { id: itemId }, data: { entityId: ent.id } });
}

const PLACEHOLDER = /^(none|null|unknown|n\/a|na|anonymous|-|wikipedia|youtube|reddit|facebook|x|twitter|telegram|tiktok)$/i;

/** Drop placeholder values a model may emit instead of an empty string. */
function clean(v: string | null | undefined): string {
  const t = (v ?? '').trim();
  return t && !PLACEHOLDER.test(t) ? t : '';
}
