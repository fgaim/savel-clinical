/**
 * Fixed-window rate limits in Redis, with an in-memory fallback when Redis is down so a
 * Redis outage never opens the login form to unlimited guessing.
 */
import { redis } from '@/lib/queue';

export const RATE_LIMITS = {
  loginIp: { limit: 20, windowSec: 15 * 60 },
  loginEmail: { limit: 8, windowSec: 15 * 60 },
  capture: { limit: 240, windowSec: 60 * 60 },
  mcp: { limit: 600, windowSec: 60 * 60 },
} as const;

const memory = new Map<string, { n: number; reset: number }>();

/** Returns true when the call is allowed. */
export async function hit(key: string, rule: { limit: number; windowSec: number }): Promise<boolean> {
  const k = `clinical:rl:${key}`;
  try {
    const res = await redis().multi().incr(k).expire(k, rule.windowSec, 'NX').exec();
    const n = Number(res?.[0]?.[1] ?? 1);
    return n <= rule.limit;
  } catch {
    const now = Date.now();
    const e = memory.get(k);
    if (!e || e.reset < now) {
      memory.set(k, { n: 1, reset: now + rule.windowSec * 1000 });
      return true;
    }
    e.n++;
    return e.n <= rule.limit;
  }
}

export function clientIp(req: Request | { headers: Headers } | undefined): string {
  const h = req?.headers;
  return (h?.get('x-forwarded-for')?.split(',')[0] ?? h?.get('x-real-ip') ?? 'unknown').trim();
}
