import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import type { NavCounts } from '@/components/layout/sidebar';
import { getSetting } from '@/lib/settings';
import { version } from '@/package.json';

/** Sidebar entries an admin can hide (Admin → Configuration → Features). */
export const FEATURE_HREFS = { assistant: '/chat', cohort: '/cohort', briefs: '/briefs' } as const;

const SHELL_TTL_MS = 15_000;
type GlobalCounts = { at: number; worklistRed: number; rulesReview: number; proPending: number };
let globalCountsCache: GlobalCounts | null = null;

/** Clear cached sidebar badge counts immediately after a user mutation. */
export function invalidateShellCache() {
  globalCountsCache = null;
}

async function getGlobalCounts(): Promise<Omit<GlobalCounts, 'at'>> {
  const now = Date.now();
  if (globalCountsCache && now - globalCountsCache.at < SHELL_TTL_MS) return globalCountsCache;
  const [worklistRed, rulesReview, proPending] = await Promise.all([
    prisma.clinicalFlag.count({ where: { status: 'OPEN', severity: 'RED' } }),
    prisma.ruleSet.count({ where: { status: 'IN_REVIEW' } }),
    prisma.questionnaireResponse.count({ where: { reviewedAt: null } }),
  ]);
  globalCountsCache = { at: now, worklistRed, rulesReview, proPending };
  return globalCountsCache;
}

/** Badge counts, remembered sidebar state and the platform version for the app shell. */
export async function shellState(userId: string): Promise<{ counts: NavCounts; collapsed: boolean; folded: string[]; version: string }> {
  const [globalCounts, jar, notifications, shown] = await Promise.all([
    getGlobalCounts(),
    cookies(),
    prisma.notification.count({ where: { userId, readAt: null } }),
    Promise.all(Object.keys(FEATURE_HREFS).map((k) => getSetting<boolean>(`features.${k}`))),
  ]);
  const hidden = Object.values(FEATURE_HREFS).filter((_, i) => !shown[i]);
  return {
    counts: { notifications, ...globalCounts, hidden },
    collapsed: jar.get('clinical_sidebar_collapsed')?.value === 'true',
    folded: decodeURIComponent(jar.get('clinical_sidebar_folded')?.value ?? '').split(',').filter(Boolean),
    version,
  };
}
