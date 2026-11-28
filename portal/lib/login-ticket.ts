/**
 * Two-step sign-in: after the password checks out for an account with two-factor, the user
 * gets a short-lived signed ticket (HMAC with AUTH_SECRET) that the code step redeems, so the
 * password is not sent twice and the code step cannot be reached without it.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const TTL_MS = 5 * 60_000;

function sign(payload: string): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error('AUTH_SECRET is required');
  return createHmac('sha256', `clinical-login:${s}`).update(payload).digest('base64url');
}

export function issueTicket(userId: string, now = Date.now()): string {
  const payload = `${userId}.${now + TTL_MS}`;
  return `${Buffer.from(payload).toString('base64url')}.${sign(payload)}`;
}

/** The user id if the ticket is authentic and unexpired. */
export function redeemTicket(ticket: string, now = Date.now()): string | null {
  const [p, mac] = ticket.split('.');
  if (!p || !mac) return null;
  const payload = Buffer.from(p, 'base64url').toString();
  const expected = sign(payload);
  if (expected.length !== mac.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null;
  const [userId, exp] = payload.split('.');
  return userId && Number(exp) > now ? userId : null;
}
