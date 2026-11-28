import { cache } from 'react';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { datePrefs, TZ_COOKIE, type DatePrefs } from '@/lib/datetime';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { roleHas } from '@/lib/roles';
import { config } from '@/lib/config';
import type { Role } from '@/generated/prisma/client';

/** Per-request cached session + DB status lookup so Layout and Page share a single query. */
const activeSessionUser = cache(async () => {
  const session = await auth();
  if (!session?.user?.id) return { state: 'unauthenticated' as const, user: null, demo: null };
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, name: true, title: true, image: true, role: true, status: true, timezone: true, dateFormat: true, timeFormat: true, locale: true, patientId: true },
  });
  if (!user || user.status !== 'ACTIVE') return { state: 'expired' as const, user: null, demo: null };
  // Demoing as a persona: the real account must still be active, and the shell shows who is behind it.
  let demo: { realId: string; realName: string; realRole: Role; until: number } | null = null;
  if (session.user.realId) {
    const real = await prisma.user.findUnique({ where: { id: session.user.realId }, select: { name: true, email: true, role: true, status: true } });
    if (!real || real.status !== 'ACTIVE') return { state: 'expired' as const, user: null, demo: null };
    demo = { realId: session.user.realId, realName: real.name ?? real.email, realRole: real.role, until: session.user.demoUntil ?? 0 };
  }
  return { state: 'active' as const, user, demo };
});

/** `ANY`: any active account, patient or staff. Otherwise the lowest role allowed (lib/roles.ts). */
export type Need = Role | 'ANY';
const allowed = (role: Role, need: Need) => need === 'ANY' || roleHas(role, need);

/** Where a person lands after sign-in: patients in their portal, staff on Today. */
export const homeFor = (role: Role) => (role === 'PATIENT' ? '/me' : '/today');

/** Validates the session against the database: a disabled or deleted user is signed out. */
export async function requireAuth(need: Need = 'NURSE') {
  const res = await activeSessionUser();
  if (res.state === 'unauthenticated') redirect('/login');
  if (res.state === 'expired' || !res.user) redirect('/login?error=SessionExpired');
  if (!allowed(res.user.role, need)) redirect(`${homeFor(res.user.role)}?error=forbidden`);
  return res.user;
}

/** Validates an API request session against the database; returns the active user or null. */
export async function requireApiAuth(need: Need = 'NURSE') {
  const res = await activeSessionUser();
  if (res.state !== 'active' || !res.user || !allowed(res.user.role, need)) return null;
  return res.user;
}

/** The signed-in user without redirecting (public pages that adapt when signed in). */
export async function currentUser() {
  const res = await activeSessionUser();
  return res.state === 'active' ? res.user : null;
}

/**
 * Demo persona state for the app shell: whether the Demo personas page is offered (signed-in
 * staff, or anyone currently demoing), and who is really signed in while acting as a persona.
 */
export async function demoShell(): Promise<DemoShell> {
  const res = await activeSessionUser();
  if (res.state !== 'active' || !res.user) return { available: false, realRole: null, acting: null };
  const on = config.demoPersonas();
  return {
    available: !!res.demo || (on && res.user.role !== 'PATIENT'),
    realRole: res.demo?.realRole ?? res.user.role,
    acting: res.demo ? { realName: res.demo.realName, until: res.demo.until } : null,
  };
}
export type DemoShell = { available: boolean; realRole: Role | null; acting: { realName: string; until: number } | null };

/** The signed-in person's date and time preferences; "automatic" uses the zone the browser reported. */
export const currentDatePrefs = cache(async (): Promise<DatePrefs> => {
  const [res, jar] = await Promise.all([activeSessionUser(), cookies()]);
  return datePrefs(res.user ?? {}, jar.get(TZ_COOKIE)?.value ? decodeURIComponent(jar.get(TZ_COOKIE)!.value) : null);
});

export function hasRole(role: Role, min: Role) {
  return roleHas(role, min);
}
