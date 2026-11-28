import NextAuth from 'next-auth';
import { NextResponse, type NextRequest } from 'next/server';
import { authConfig } from '@/lib/auth.config';

const { auth } = NextAuth(authConfig);

const PUBLIC = [/^\/login/, /^\/api\/auth\//, /^\/api\/health$/, /^\/robots\.txt$/, /^\/_next\//, /^\/favicon/];

function csp(nonce: string): string {
  const dev = process.env.NODE_ENV !== 'production';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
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
  if (req.nextUrl.protocol === 'https:') {
    out.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  }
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
