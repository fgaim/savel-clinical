import { z } from 'zod';
import type { JWT } from 'next-auth/jwt';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { audit } from '@/lib/audit';
import { roleHas } from '@/lib/roles';
import type { Role } from '@/generated/prisma/client';

/**
 * Demo personas, for signed-in people only. A staff member can act as a synthetic account (an
 * email on the demo domain) for a limited time, then return to themselves. Nothing about the
 * personas is shown before sign-in, and the persona accounts have no usable password.
 *
 * The switch rewrites the session token (jwt callback, trigger "update") and is validated here on
 * the server every time, so a crafted session update gains nothing:
 *   - the real account must be active staff;
 *   - the target must be an active account on the demo domain (never the configured first admin);
 *   - the target's role may not exceed the real role (the patient persona is open to all staff);
 *   - switches lapse after DEMO_TTL_MS (lib/auth.config.ts) and are audited under the real account.
 */
export const DEMO_TTL_MS = 2 * 60 * 60 * 1000;

export function isDemoPersona(email: string): boolean {
  const e = email.toLowerCase();
  return config.demoPersonas() && e.endsWith(`@${config.demoDomain()}`) && e !== config.adminEmail();
}

/** May a person with `realRole` act as an account with `targetRole`? */
export const canDemoAs = (realRole: Role, targetRole: Role) => realRole !== 'PATIENT' && (targetRole === 'PATIENT' || roleHas(realRole, targetRole));

const Request = z.object({
  demo: z.discriminatedUnion('op', [z.object({ op: z.literal('switch'), userId: z.string().min(1) }), z.object({ op: z.literal('return') })]),
});
export type DemoRequest = z.infer<typeof Request>;

const strip = (token: JWT): JWT => {
  const t = { ...token };
  delete t.realId;
  delete t.realRole;
  delete t.demoUntil;
  return t;
};

/** Applies a session update asking to switch persona or return; anything invalid leaves the token as it was. */
export async function applyDemoRequest(token: JWT, body: unknown): Promise<JWT> {
  const req = Request.safeParse(body);
  if (!req.success || !token.id) return token;
  const realId = token.realId ?? token.id;
  const real = await prisma.user.findUnique({ where: { id: realId }, select: { id: true, role: true, status: true } });
  if (!real || real.status !== 'ACTIVE') return token;

  const backToSelf = () => ({ ...strip(token), id: real.id, role: real.role });
  if (req.data.demo.op === 'return') {
    if (!token.realId) return token;
    await audit(real.id, 'demo.return', `user:${token.id}`);
    return backToSelf();
  }

  const targetId = req.data.demo.userId;
  if (targetId === real.id) {
    if (token.realId) await audit(real.id, 'demo.return', `user:${token.id}`);
    return backToSelf();
  }
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, role: true, status: true } });
  if (!target || target.status !== 'ACTIVE' || !isDemoPersona(target.email) || !canDemoAs(real.role, target.role)) {
    await audit(real.id, 'demo.switch_refused', `user:${targetId}`);
    return token;
  }
  await audit(real.id, 'demo.switch', `user:${target.id}`, { persona: target.email, role: target.role });
  return { ...strip(token), id: target.id, role: target.role, realId: real.id, realRole: real.role, demoUntil: Date.now() + DEMO_TTL_MS };
}
