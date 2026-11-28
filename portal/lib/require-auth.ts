import { cache } from 'react';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { datePrefs, TZ_COOKIE, type DatePrefs } from '@/lib/datetime';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { roleHas } from '@/lib/roles';
import type { Role } from '@/generated/prisma/client';

const activeSessionUser = cache(async () => {
  const session = await auth();
  if (!session?.user?.id) return { state: 'unauthenticated' as const, user: null };
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, name: true, role: true, status: true, timezone: true, dateFormat: true, timeFormat: true },
  });
  if (!user || user.status !== 'ACTIVE') return { state: 'expired' as const, user: null };
  return { state: 'active' as const, user };
});

export async function requireAuth(min: Role = 'CLINICIAN') {
  const res = await activeSessionUser();
  if (res.state === 'unauthenticated') redirect('/login');
  if (res.state === 'expired' || !res.user) redirect('/login?error=SessionExpired');
  if (!roleHas(res.user.role, min)) redirect('/worklist?error=forbidden');
  return res.user;
}

export async function requireApiAuth(min: Role = 'CLINICIAN') {
  const res = await activeSessionUser();
  if (res.state !== 'active' || !res.user || !roleHas(res.user.role, min)) return null;
  return res.user;
}

export const currentDatePrefs = cache(async (): Promise<DatePrefs> => {
  const [res, jar] = await Promise.all([activeSessionUser(), cookies()]);
  return datePrefs(res.user ?? {}, jar.get(TZ_COOKIE)?.value ? decodeURIComponent(jar.get(TZ_COOKIE)!.value) : null);
});

export function hasRole(role: Role, min: Role) {
  return roleHas(role, min);
}
