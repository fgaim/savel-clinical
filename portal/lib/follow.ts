/**
 * Follow an actor (E163): one source per account that can be collected on its own, so the
 * actor's new posts come in even when no search would find them. Posts from these sources are
 * the actor's (lib/pipeline/ingest.ts). Unfollowing turns the sources off; nothing is deleted.
 *
 *   telegram   the channel itself                    youtube   the channel's own feed (RSS)
 *   x, tiktok, facebook   a search for posts under the account's address (site:x.com/name)
 *   reddit users and Wikipedia editors cannot be followed: no collector reads them.
 */
import { prisma } from '@/lib/prisma';
import { freeSourceId } from '@/lib/sources';
import { youTubeChannelLink, youTubeFeedUrl } from '@/lib/youtube';
import type { Prisma } from '@/generated/prisma/client';

type Plan = { follow: string; kind: string; url: string; params: Record<string, unknown>; name: string; intervalMinutes: number; maxAgeDays: number };
const SEARCHED: Record<string, string> = { x: 'x.com', tiktok: 'tiktok.com', facebook: 'facebook.com' };
const PLATFORM: Record<string, string> = { x: 'X', tiktok: 'TikTok', facebook: 'Facebook', telegram: 'Telegram', youtube: 'YouTube' };

export const canFollow = (platform: string) => platform in SEARCHED || platform === 'telegram' || platform === 'youtube';

async function plan(actor: string, a: { platform: string; handle: string }): Promise<Plan | { follow: string; error: string }> {
  const follow = `${a.platform}:${a.handle}`;
  const name = `${actor} (${PLATFORM[a.platform] ?? a.platform})`;
  if (a.platform === 'telegram') return { follow, kind: 'telegram', url: '', params: { channel: a.handle.replace(/^@/, ''), prefilter: true }, name, intervalMinutes: 180, maxAgeDays: 3 };
  if (a.platform === 'youtube') {
    const feed = await youTubeFeedUrl(youTubeChannelLink(a.handle));
    return 'error' in feed ? { follow, error: feed.error } : { follow, kind: 'rss', url: feed.url, params: { prefilter: true }, name, intervalMinutes: 360, maxAgeDays: 7 };
  }
  const site = SEARCHED[a.platform];
  if (site) {
    const path = a.platform === 'x' ? a.handle.replace(/^@/, '') : a.handle;
    return { follow, kind: 'searxng', url: '', params: { query: `site:${site}/${path}`, time_range: 'day', prefilter: true }, name, intervalMinutes: 240, maxAgeDays: 3 };
  }
  return { follow, error: `${PLATFORM[a.platform] ?? a.platform} accounts cannot be followed yet.` };
}

/** Start (or resume) following each of the actor's accounts. */
export async function followActor(entityId: string, userId: string): Promise<{ added: string[]; resumed: string[]; problems: string[] }> {
  const e = await prisma.entity.findUniqueOrThrow({ where: { id: entityId }, select: { displayName: true, accounts: { select: { platform: true, handle: true } }, sources: { select: { id: true, enabled: true, params: true } } } });
  const out = { added: [] as string[], resumed: [] as string[], problems: [] as string[] };
  for (const a of e.accounts) {
    if (!canFollow(a.platform)) continue;
    const p = await plan(e.displayName, a);
    const existing = e.sources.find((s) => (s.params as { follow?: string } | null)?.follow === p.follow);
    if (existing) {
      if (!existing.enabled) { await prisma.source.update({ where: { id: existing.id }, data: { enabled: true } }); out.resumed.push(existing.id); }
      continue;
    }
    if ('error' in p) { out.problems.push(`${a.handle}: ${p.error}`); continue; }
    const id = await freeSourceId(p.name);
    await prisma.source.create({
      data: {
        id, name: p.name, kind: p.kind, url: p.url, params: { ...p.params, follow: p.follow } as Prisma.InputJsonObject, category: 'social', tier: 2,
        maxItems: 60, maxAgeDays: p.maxAgeDays, intervalMinutes: p.intervalMinutes, enabled: true, createdById: userId, entityId,
      },
    });
    out.added.push(id);
  }
  return out;
}

/** Stop following: its sources are turned off and kept, so following again resumes them. */
export async function unfollowActor(entityId: string): Promise<number> {
  return (await prisma.source.updateMany({ where: { entityId, enabled: true }, data: { enabled: false } })).count;
}
