import { describe, expect, it } from 'vitest';
import { issueTicket, redeemTicket } from '@/lib/login-ticket';

process.env.AUTH_SECRET = 'test-secret';

describe('login ticket', () => {
  it('round-trips within its lifetime', () => expect(redeemTicket(issueTicket('u1', 1000), 2000)).toBe('u1'));
  it('expires after five minutes', () => expect(redeemTicket(issueTicket('u1', 0), 6 * 60_000)).toBeNull());
  it('rejects tampering', () => {
    const t = issueTicket('u1');
    const forged = `${Buffer.from(`admin.${Date.now() + 60_000}`).toString('base64url')}.${t.split('.')[1]}`;
    expect(redeemTicket(forged)).toBeNull();
  });
});
