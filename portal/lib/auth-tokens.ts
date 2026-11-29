/** One-time set-password links for invites and resets. */
import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import type { AuthTokenPurpose } from '@/generated/prisma/client';

/** Only a SHA-256 hash of a link's token is stored. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const TTL_DAYS: Record<AuthTokenPurpose, number> = { INVITE: 7, RESET: 1 };

/** Create a link; any earlier unused link for the same user and purpose stops working. */
export async function createSetPasswordLink(userId: string, purpose: AuthTokenPurpose): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await prisma.authToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: new Date() } });
  await prisma.authToken.create({ data: { userId, purpose, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + TTL_DAYS[purpose] * 86_400_000) } });
  return `${config.appUrl()}/set-password?token=${token}`;
}

export async function findValidToken(token: string) {
  if (!token) return null;
  const row = await prisma.authToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { select: { id: true, email: true, name: true, status: true } } } });
  if (!row || row.usedAt || row.expiresAt < new Date() || row.user.status !== 'ACTIVE') return null;
  return row;
}
