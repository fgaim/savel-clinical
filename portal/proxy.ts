import NextAuth from 'next-auth';
import { NextResponse, type NextRequest } from 'next/server';
import { authConfig } from '@/lib/auth.config';

const { auth } = NextAuth(authConfig);

// /api/capture and /api/mcp authenticate with a personal API token inside the handler.
const PUBLIC = [/^\/$/, /^\/subscribe\//, /^\/api\/subscribe\//, /^\/p(\/|$)/, /^\/login/, /^\/set-password/, /^\/api\/auth\//, /^\/api\/health$/, /^\/robots\.txt$/, /^\/api\/capture$/, /^\/api\/mcp$/, /^\/_next\//, /^\/favicon/, /^\/icon/, /^\/sw\.js$/, /^\/manifest\.webmanifest$/];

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
    "frame-src https://www.youtube-nocookie.com", // the video of a YouTube post (E208)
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
  if (!/^\/p(\/|$)/.test(req.nextUrl.pathname)) out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  out.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (req.nextUrl.protocol === 'https:') out.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  return out;
}

export default auth((req) => {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return withSecurity(req);
  if (!req.auth?.user) {
    if (pathname.startsWith('/api/')) return withSecurity(req, NextResponse.json({ error: 'unauthorized' }, { status: 401 }));
    return withSecurity(req, NextResponse.redirect(new URL('/login', req.nextUrl)));
  }
  return withSecurity(req);
});

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
