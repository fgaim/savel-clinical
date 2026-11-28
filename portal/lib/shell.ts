import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import type { NavCounts } from '@/components/layout/sidebar';
import { version } from '@/package.json';

/** Badge counts, remembered sidebar state, and platform version for AppShell (ported from erena.fyi). */
export async function shellState(): Promise<{ counts: NavCounts; collapsed: boolean; folded: string[]; version: string }> {
  const [redFlags, amberFlags, conflicts, jar] = await Promise.all([
    prisma.clinicalFlag.count({ where: { status: 'OPEN', severity: 'RED' } }),
    prisma.clinicalFlag.count({ where: { status: 'OPEN', severity: 'AMBER' } }),
    prisma.extractedFact.count({ where: { conflictStatus: 'CONFLICT' } }),
    cookies(),
  ]);

  return {
    counts: { redFlags, amberFlags, conflicts },
    collapsed: jar.get('clinical_sidebar_collapsed')?.value === 'true',
    folded: decodeURIComponent(jar.get('clinical_sidebar_folded')?.value ?? '').split(',').filter(Boolean),
    version,
  };
}
