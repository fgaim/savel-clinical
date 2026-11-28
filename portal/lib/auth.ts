import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { authConfig } from '@/lib/auth.config';
import { audit } from '@/lib/audit';
import { decryptSecret, verifyTotp } from '@/lib/mfa';
import { redeemTicket } from '@/lib/login-ticket';
import { RATE_LIMITS, hit } from '@/lib/rate-limit';
import { applyDemoRequest } from '@/lib/demo';
import type { User } from '@/generated/prisma/client';

/**
 * Step 1 of sign-in: rate-limited password check. Returns the user when the password is right
 * (whether or not two-factor is on); the caller decides whether a code step follows.
 */
export async function checkPassword(emailRaw: string, password: string, ip: string): Promise<User | 'rate_limited' | null> {
  const email = emailRaw.trim().toLowerCase();
  const [ipOk, emailOk] = await Promise.all([hit(`login:ip:${ip}`, RATE_LIMITS.loginIp), hit(`login:email:${email}`, RATE_LIMITS.loginEmail)]);
  if (!ipOk || !emailOk) {
    await audit(null, 'user.login_rate_limited', `email:${email}`, { ip });
    return 'rate_limited';
  }
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status !== 'ACTIVE' || !user.passwordHash) return null;
  return (await bcrypt.compare(password, user.passwordHash)) ? user : null;
}

const PasswordLogin = z.object({ email: z.email(), password: z.string().min(1) });
const CodeLogin = z.object({ ticket: z.string().min(10), code: z.string().min(6) });

async function done(user: User) {
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(user.id, 'user.login', `user:${user.id}`);
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

export const { handlers, auth, signIn, signOut, unstable_update: updateSession } = NextAuth({
  ...authConfig,
  trustHost: true,
  callbacks: {
    ...authConfig.callbacks,
    // Node-side only: a session update may ask for a demo persona switch (validated in lib/demo.ts).
    async jwt(params) {
      const token = await authConfig.callbacks.jwt(params);
      return params.trigger === 'update' ? applyDemoRequest(token, params.session) : token;
    },
  },
  providers: [
    Credentials({
      credentials: { email: {}, password: {}, ticket: {}, code: {} },
      async authorize(raw, request) {
        const ip = (request?.headers?.get('x-forwarded-for')?.split(',')[0] ?? 'unknown').trim();
        // Step 2: a ticket from the password step plus an authenticator code.
        const code = CodeLogin.safeParse(raw);
        if (code.success) {
          const userId = redeemTicket(code.data.ticket);
          if (!userId || !(await hit(`login:code:${userId}`, RATE_LIMITS.loginEmail))) return null;
          const user = await prisma.user.findUnique({ where: { id: userId } });
          if (!user || user.status !== 'ACTIVE' || !user.mfaEnabled || !user.mfaSecret) return null;
          if (!verifyTotp(decryptSecret(user.mfaSecret), code.data.code)) {
            await audit(user.id, 'user.login_mfa_failed', `user:${user.id}`);
            return null;
          }
          return done(user);
        }
        // Password only: never enough for an account with two-factor on.
        const pw = PasswordLogin.safeParse(raw);
        if (!pw.success) return null;
        const user = await checkPassword(pw.data.email, pw.data.password, ip);
        if (!user || user === 'rate_limited' || user.mfaEnabled) return null;
        return done(user);
      },
    }),
  ],
});
