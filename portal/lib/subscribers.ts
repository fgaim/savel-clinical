/**
 * Extended community subscribers (E142): people who receive briefs by email and never sign in.
 * Admins add them; each person confirms (opt-in) and can leave from any email. The list is
 * separate from users and from the community directory.
 *
 * Links go to a page with a button, never a state change on GET: mail scanners open links.
 */
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { sendEmail } from '@/lib/email';
import type { Brief, Subscriber } from '@/generated/prisma/client';

export const newSubscriberToken = () => randomBytes(24).toString('base64url');
export const confirmLink = (token: string) => `${config.appUrl()}/subscribe/confirm?t=${token}`;
export const leaveLink = (token: string) => `${config.appUrl()}/subscribe/leave?t=${token}`;

const email = z.string().trim().toLowerCase().email().max(200);

/** One person per line: `email`, `Name <email>` or `email, Name`. Returns the valid ones and the lines that were not. */
export function parseSubscriberList(text: string): { people: { email: string; name: string | null }[]; invalid: string[] } {
  const people = new Map<string, string | null>();
  const invalid: string[] = [];
  for (const raw of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const angle = raw.match(/^(.*?)<([^>]+)>$/);
    const [addr, name] = angle ? [angle[2], angle[1]] : raw.includes(',') ? [raw.split(',')[0], raw.split(',').slice(1).join(',')] : [raw, ''];
    const ok = email.safeParse(addr);
    if (!ok.success) { invalid.push(raw); continue; }
    people.set(ok.data, name.trim().replace(/^"|"$/g, '').slice(0, 120) || people.get(ok.data) || null);
  }
  return { people: [...people].map(([e, n]) => ({ email: e, name: n })), invalid };
}

/** Confirm (INVITED → ACTIVE) or leave (→ UNSUBSCRIBED) by link token. Returns the subscriber, or null for an unknown token. */
export async function setSubscription(token: string, action: 'confirm' | 'leave') {
  if (!token || token.length > 100) return null;
  const s = await prisma.subscriber.findUnique({ where: { token } });
  if (!s) return null;
  // An editor's "disable" outranks an old invitation link; leaving always works.
  if (action === 'confirm' && (s.status === 'INVITED' || s.status === 'UNSUBSCRIBED')) return prisma.subscriber.update({ where: { id: s.id }, data: { status: 'ACTIVE', confirmedAt: new Date(), unsubscribedAt: null } });
  if (action === 'leave' && s.status !== 'UNSUBSCRIBED') return prisma.subscriber.update({ where: { id: s.id }, data: { status: 'UNSUBSCRIBED', unsubscribedAt: new Date() } });
  return s;
}

export async function sendInvitation(s: Pick<Subscriber, 'email' | 'name' | 'token' | 'daily' | 'weekly'>, inviter: string) {
  const what = [s.weekly && 'the weekly community rollup', s.daily && 'the daily situation brief'].filter(Boolean).join(' and ');
  const md = [
    `${s.name ? `Dear ${s.name},` : 'Hello,'}`,
    `${inviter} has invited you to receive ${what || 'briefings'} from erena.fyi by email: a short, sourced summary of what is being said about Eritrea and Eritreans, which claims are false and why, and what deserves to be shared.`,
    `[Yes, send me the briefings](${confirmLink(s.token)})`,
    'If you do nothing, you will not receive anything. You can stop at any time from any email.',
  ].join('\n\n');
  return sendEmail(s.email, 'Invitation: erena.fyi briefings', md);
}

/** The one footer every brief email carries, for subscribers and members alike. */
export function briefFooter(reason: string, unsubscribe: string): string {
  return `\n\n---\n${reason} Turn off these emails by [unsubscribing](${unsubscribe}).`;
}

/** RFC 8058 one-click unsubscribe headers: mail apps show their own Unsubscribe button. */
export function unsubscribeHeaders(oneClickUrl: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}

function footer(s: Pick<Subscriber, 'token'>): string {
  return briefFooter('You receive this from erena.fyi briefings.', leaveLink(s.token));
}

// ------------------------------------------------------------------ members' brief emails

export type BriefKindWord = 'daily' | 'weekly';
export const memberLeaveLink = (token: string, kind: BriefKindWord) => `${config.appUrl()}/subscribe/leave?u=${token}&k=${kind}`;
const memberOneClick = (token: string, kind: BriefKindWord) => `${config.appUrl()}/api/subscribe/leave?u=${token}&k=${kind}`;

/** A member's brief email: the brief, and a footer whose link turns this kind off without signing in. */
export function memberBriefEmail(markdown: string, user: { unsubscribeToken: string }, kind: BriefKindWord): { markdown: string; headers: Record<string, string> } {
  const what = kind === 'daily' ? 'the daily brief' : 'the weekly digest';
  return {
    markdown: markdown + briefFooter(`You received this ${what} from erena.fyi.`, memberLeaveLink(user.unsubscribeToken, kind)),
    headers: unsubscribeHeaders(memberOneClick(user.unsubscribeToken, kind)),
  };
}

/** Turn off one kind of brief email for the member behind a token. Returns the user, or null for an unknown token. */
export async function leaveMemberBriefs(token: string, kind: BriefKindWord) {
  if (!token || token.length > 100) return null;
  const u = await prisma.user.findUnique({ where: { unsubscribeToken: token }, select: { id: true } });
  if (!u) return null;
  return prisma.user.update({ where: { id: u.id }, data: kind === 'daily' ? { emailBriefs: false } : { emailWeeklyBrief: false }, select: { id: true, email: true } });
}

/** One message per subscriber (addresses never disclosed), with a one-click List-Unsubscribe. Returns how many were sent. */
export async function sendBriefToSubscribers(brief: Pick<Brief, 'title' | 'markdown'>, which: 'daily' | 'weekly', pauseMs = 600): Promise<number> {
  const subs = await prisma.subscriber.findMany({ where: { status: 'ACTIVE', [which]: true }, select: { email: true, token: true } });
  let sent = 0;
  for (const s of subs) {
    const r = await sendEmail(s.email, brief.title, brief.markdown + footer(s), {
      headers: unsubscribeHeaders(`${config.appUrl()}/api/subscribe/leave?t=${s.token}`),
    });
    if (r.sent) sent++;
    await new Promise((res) => setTimeout(res, pauseMs)); // stay under the provider's rate limit
  }
  return sent;
}

/** The subscribers list's tabs and search as a query, shared by the page and its batch actions. */
export const SUBSCRIBER_TABS: Record<string, ('INVITED' | 'ACTIVE' | 'UNSUBSCRIBED' | 'DISABLED')[] | null> = { '': null, active: ['ACTIVE'], invited: ['INVITED'], disabled: ['DISABLED'], left: ['UNSUBSCRIBED'] };
export function subscriberWhere(f: { tab?: string; q?: string }) {
  const statuses = SUBSCRIBER_TABS[f.tab ?? ''] ?? null;
  const q = f.q?.trim();
  return {
    ...(statuses ? { status: { in: statuses } } : {}),
    ...(q ? { OR: [{ email: { contains: q, mode: 'insensitive' as const } }, { name: { contains: q, mode: 'insensitive' as const } }, { affiliation: { contains: q, mode: 'insensitive' as const } }] } : {}),
  };
}
