import NextAuth from 'next-auth';
import { NextResponse, type NextRequest } from 'next/server';
import { authConfig } from '@/lib/auth.config';

const { auth } = NextAuth(authConfig);

// Public: the landing page, sign-in and set-password, health, and static assets. Everything else needs a session.
const PUBLIC = [/^\/$/, /^\/login/, /^\/set-password/, /^\/api\/auth\//, /^\/api\/health$/, /^\/robots\.txt$/, /^\/_next\//, /^\/favicon/, /^\/icon/, /^\/manifest\.webmanifest$/];

/**
 * Strict per-request CSP (savel-core pattern): a fresh nonce, `strict-dynamic`, no inline
 * script without the nonce. Next.js reads the nonce from the request's CSP header and applies
 * it to its own scripts. Dev needs 'unsafe-eval' for React's debugging tools.
 */
function csp(nonce: string): string {
  const dev = process.env.NODE_ENV !== 'production';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

function withSecurity(req: NextRequest, res?: NextResponse): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = csp(nonce);
  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', policy);
  const out = res ?? NextResponse.next({ request: { headers } });
  out.headers.set('Content-Security-Policy', policy);
  out.headers.set('X-Frame-Options', 'DENY');
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  out.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (req.nextUrl.protocol === 'https:') out.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  return out;
}

const handler = auth((req) => {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return withSecurity(req);
  if (!req.auth?.user) {
    if (pathname.startsWith('/api/')) return withSecurity(req, NextResponse.json({ error: 'unauthorized' }, { status: 401 }));
    return withSecurity(req, NextResponse.redirect(new URL('/login', req.nextUrl)));
  }
  return withSecurity(req);
});

/**
 * Auth.js refreshes the session cookie on every request it sees, with the token the request came in
 * with. Anything that runs concurrently (server actions, RSC fetches and prefetches, images, API
 * calls) can return after a server action that rewrote the session (a demo persona switch,
 * lib/demo.ts) and revert it. So only full page loads refresh the session; on everything else the
 * refresh is dropped. The session's 7-day lifetime still rolls with every page load.
 */
export default async function proxy(req: NextRequest, ev: Parameters<typeof handler>[1]) {
  const res = (await handler(req, ev)) as NextResponse | undefined;
  const pageLoad = req.method === 'GET' && !req.headers.has('rsc') && !req.headers.has('next-router-prefetch') && (req.headers.get('sec-fetch-dest') ?? 'document') === 'document';
  if (!res || pageLoad) return res;
  const cookies = res.headers.getSetCookie();
  if (!cookies.some((c) => c.includes('session-token'))) return res;
  res.headers.delete('set-cookie');
  for (const c of cookies) if (!c.includes('session-token')) res.headers.append('set-cookie', c);
  return res;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
