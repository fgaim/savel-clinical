import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '@/lib/prisma';

const PREFIX = 'sclin_';

/** What a token opens: the browser extension's capture, or the MCP server for an AI assistant (E169). */
export type TokenScope = 'capture' | 'mcp';

/** How long a new AI-assistant key lasts, in days (0: never expires). */
export const KEY_LIFETIMES = [30, 90, 365, 0] as const;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Create a token; the plaintext is returned once and never stored. */
export async function createToken(userId: string, name: string, scope: TokenScope = 'capture', days = 0): Promise<string> {
  const token = `${PREFIX}${randomBytes(24).toString('base64url')}`;
  const expiresAt = days ? new Date(Date.now() + days * 86_400_000) : null;
  await prisma.apiToken.create({ data: { userId, name, scope, expiresAt, prefix: token.slice(0, 12), tokenHash: hashToken(token) } });
  return token;
}

export type TokenFailure = 'no_credentials' | 'wrong_header_name' | 'malformed_header' | 'unknown_key' | 'wrong_scope' | 'revoked' | 'expired' | 'user_inactive';

/** Why a key was refused, in words safe to return to the client (after Savel's lib/api-keys.ts). */
export const TOKEN_ERRORS: Record<TokenFailure, string> = {
  no_credentials: 'Missing key. Send it as "Authorization: Bearer <key>" (or "X-API-Key: <key>").',
  wrong_header_name: 'Found an "Authentication" header: the header is called "Authorization". Send "Authorization: Bearer <key>".',
  malformed_header: 'Malformed Authorization header. Expected "Authorization: Bearer <key>".',
  unknown_key: 'Unknown key. It may have been deleted: create a new one in Savel Clinical.',
  wrong_scope: 'This key is for another use (a browser-extension key cannot open the AI-assistant connection, and the other way round).',
  revoked: 'This key was revoked. Create a new one in Savel Clinical.',
  expired: 'This key has expired. Create a new one in Savel Clinical.',
  user_inactive: 'The account that owns this key is not active.',
};

function extractToken(req: Request): { token: string } | { failure: TokenFailure } {
  const header = req.headers.get('authorization');
  if (header) {
    if (!/^Bearer\s/i.test(header)) return { failure: 'malformed_header' };
    const token = header.slice(7).trim();
    return token ? { token } : { failure: 'malformed_header' };
  }
  // For clients that cannot set an Authorization header.
  const apiKey = req.headers.get('x-api-key')?.trim();
  if (apiKey) return { token: apiKey };
  if (req.headers.get('authentication')) return { failure: 'wrong_header_name' };
  return { failure: 'no_credentials' };
}

/** The active user behind a key of this scope, or why there is none. */
export async function authenticateToken(req: Request, scope: TokenScope) {
  const got = extractToken(req);
  if ('failure' in got) return { ok: false as const, reason: got.failure };
  if (!got.token.startsWith(PREFIX)) return { ok: false as const, reason: 'unknown_key' as const };
  const row = await prisma.apiToken.findUnique({ where: { tokenHash: hashToken(got.token) }, include: { user: true } });
  const reason: TokenFailure | null = !row ? 'unknown_key' : row.scope !== scope ? 'wrong_scope' : row.revokedAt ? 'revoked' : row.expiresAt && row.expiresAt < new Date() ? 'expired' : row.user.status !== 'ACTIVE' ? 'user_inactive' : null;
  if (reason || !row) return { ok: false as const, reason: reason ?? 'unknown_key' };
  // Usage stamp: must not slow or fail the request.
  prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  return { ok: true as const, user: row.user, tokenId: row.id };
}

/** The active user behind a Bearer token of this scope, or null. */
export async function userForRequest(req: Request, scope: TokenScope = 'capture') {
  const r = await authenticateToken(req, scope);
  return r.ok ? r.user : null;
}
