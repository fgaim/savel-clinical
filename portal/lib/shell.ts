import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import type { NavCounts } from '@/components/layout/sidebar';
import { getSetting } from '@/lib/settings';
import { waitingWhere, openItem } from '@/lib/queues';
import { version } from '@/package.json';

/** Sidebar entries an admin can hide from members (Admin → Configuration → Features). */
export const FEATURE_HREFS = { chat: '/chat', claims: '/claims', narratives: '/narratives', network: '/network', entities: '/entities', watch: '/watch', knowledge: '/knowledge' } as const;

const SHELL_TTL_MS = 15_000;
type GlobalCounts = { at: number; rebut: number; flag: number; amplify: number; drafts: number; entities: number; community: number };
let globalCountsCache: GlobalCounts | null = null;

/** Clear cached sidebar badge counts immediately after a user mutation. */
export function invalidateShellCache() {
  globalCountsCache = null;
}

async function getGlobalCounts(): Promise<Omit<GlobalCounts, 'at'>> {
  const now = Date.now();
  if (globalCountsCache && now - globalCountsCache.at < SHELL_TTL_MS) {
    return globalCountsCache;
  }
  const [[rebut, flag, amplify], drafts, entities, community] = await Promise.all([
    Promise.all([
      prisma.item.count({ where: waitingWhere('REBUT') }),
      prisma.item.count({ where: waitingWhere('FLAG') }),
      prisma.item.count({ where: waitingWhere('AMPLIFY') }),
    ]),
    prisma.draft.count({ where: { status: 'DRAFT', item: openItem() } }),
    prisma.entity.count({ where: { status: 'PROPOSED' } }),
    prisma.communityMember.count({ where: { status: 'PENDING' } }),
  ]);
  globalCountsCache = { at: now, rebut, flag, amplify, drafts, entities, community };
  return globalCountsCache;
}

/** Badge counts, remembered sidebar state and the platform version for the app shell. */
export async function shellState(userId: string): Promise<{ counts: NavCounts; collapsed: boolean; folded: string[]; version: string }> {
  const [globalCounts, jar, publicSite, notifications, communityOn, shown] = await Promise.all([
    getGlobalCounts(),
    cookies(),
    getSetting<boolean>('public.siteEnabled'),
    prisma.notification.count({ where: { userId, readAt: null } }),
    getSetting<boolean>('community.enabled'),
    Promise.all(Object.keys(FEATURE_HREFS).map((k) => getSetting<boolean>(`features.${k}`))),
  ]);
  const hidden = Object.values(FEATURE_HREFS).filter((_, i) => !shown[i]);
  return {
    counts: {
      notifications,
      rebut: globalCounts.rebut,
      flag: globalCounts.flag,
      amplify: globalCounts.amplify,
      drafts: globalCounts.drafts,
      entities: globalCounts.entities,
      community: globalCounts.community,
      publicSite,
      communityOn,
      hidden,
    },
    collapsed: jar.get('erena_sidebar_collapsed')?.value === 'true',
    folded: decodeURIComponent(jar.get('erena_sidebar_folded')?.value ?? '').split(',').filter(Boolean),
    version,
  };
}
