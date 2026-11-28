import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, decryptSecret, encryptSecret, totp, verifyTotp } from '@/lib/mfa';

describe('TOTP', () => {
  // RFC 6238 test vector: secret "12345678901234567890", T=59s -> 94287082 (8 digits) / 287082 (6 digits)
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  it('matches the RFC 6238 vector', () => expect(totp(secret, 59_000)).toBe('287082'));
  it('round-trips base32', () => expect(base32Decode(secret).toString()).toBe('12345678901234567890'));
  it('accepts one step of drift and rejects others', () => {
    expect(verifyTotp(secret, totp(secret, 1_000_000), 1_000_000 + 30_000)).toBe(true);
    expect(verifyTotp(secret, totp(secret, 1_000_000), 1_000_000 + 120_000)).toBe(false);
    expect(verifyTotp(secret, 'abc')).toBe(false);
  });
  it('encrypts secrets at rest', () => {
    process.env.AUTH_SECRET = 'test-secret';
    const blob = encryptSecret(secret);
    expect(blob).not.toContain(secret);
    expect(decryptSecret(blob)).toBe(secret);
  });
});
