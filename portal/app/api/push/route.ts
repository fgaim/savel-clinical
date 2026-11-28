import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';

const Subscription = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/** Turn push alerts on for this device (E158): store the browser's subscription. */
export async function POST(req: Request) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  if (!config.push.enabled()) return apiError(503, 'push alerts are not configured');
  const parsed = Subscription.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid subscription');
  const { endpoint, keys } = parsed.data;
  const userAgent = req.headers.get('user-agent')?.slice(0, 300) ?? null;
  // An endpoint belongs to one browser profile: whoever signs in there last owns it.
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { userId: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent },
    update: { userId: user.id, p256dh: keys.p256dh, auth: keys.auth, userAgent },
  });
  await audit(user.id, 'push.subscribe', `user:${user.id}`);
  return NextResponse.json({ ok: true });
}

/** Turn push alerts off for this device. */
export async function DELETE(req: Request) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const parsed = z.object({ endpoint: z.string().max(1000) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid request');
  await prisma.pushSubscription.deleteMany({ where: { endpoint: parsed.data.endpoint, userId: user.id } });
  await audit(user.id, 'push.unsubscribe', `user:${user.id}`);
  return NextResponse.json({ ok: true });
}
