import type { NextAuthConfig } from 'next-auth';
import { config } from '@/lib/config';

// Dedicated cookie names so Savel Clinical never collides with Savel Core or Erena on localhost.
const secure = config.appUrl().startsWith('https://');
const cookie = (name: string, prefix: '__Secure-' | '__Host-' = '__Secure-', httpOnly = true) => ({
  name: `${secure ? prefix : ''}savel-clinical.${name}`,
  options: { httpOnly, sameSite: 'lax' as const, path: '/', secure },
});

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
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
      }
      return session;
    },
    authorized({ auth }) {
      return !!auth?.user;
    },
  },
  providers: [],
} satisfies NextAuthConfig;
