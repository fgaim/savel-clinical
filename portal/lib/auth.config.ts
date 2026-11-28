import type { NextAuthConfig } from 'next-auth';
import { config } from '@/lib/config';

// Savel Clinical's own cookie names (erena convention). Auth.js defaults (authjs.*) are shared by every Auth.js app on the
// same host, so on localhost signing in to another app (Savel, erena) would overwrite this session.
const secure = config.appUrl().startsWith('https://');
const cookie = (name: string, prefix: '__Secure-' | '__Host-' = '__Secure-', httpOnly = true) => ({
  name: `${secure ? prefix : ''}clinical.${name}`,
  options: { httpOnly, sameSite: 'lax' as const, path: '/', secure },
});

/** Edge-safe part of the auth config (used by proxy.ts). Providers live in lib/auth.ts. */
export const authConfig = {
  pages: { signIn: '/login', error: '/login' },
  session: { strategy: 'jwt', maxAge: 7 * 24 * 60 * 60 },
  cookies: {
    sessionToken: cookie('session-token'),
    callbackUrl: cookie('callback-url', '__Secure-', false),
    csrfToken: cookie('csrf-token', '__Host-'),
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = (user as { role: string }).role;
        delete token.realId;
        delete token.realRole;
        delete token.demoUntil;
      }
      // A demo persona switch (lib/demo.ts) lapses on its own: back to the real account.
      if (token.realId && (!token.demoUntil || Date.now() > token.demoUntil)) {
        token.id = token.realId;
        token.role = token.realRole;
        delete token.realId;
        delete token.realRole;
        delete token.demoUntil;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
        if (token.realId) {
          session.user.realId = token.realId;
          session.user.demoUntil = token.demoUntil;
        }
      }
      return session;
    },
    authorized({ auth }) {
      return !!auth?.user;
    },
  },
  providers: [],
} satisfies NextAuthConfig;
