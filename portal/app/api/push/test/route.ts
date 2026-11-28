import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/require-auth';
import { config } from '@/lib/config';
import { apiError } from '@/lib/api-error';
import { sendPush } from '@/lib/push';

/** Send a test alert to the signed-in person's devices. */
export async function POST() {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  if (!config.push.enabled()) return apiError(503, 'push alerts are not configured');
  const sent = await sendPush([user.id], { title: 'erena.fyi alerts are on', body: 'Urgent Flag posts will reach this device.', url: '/settings/notifications', tag: 'test' });
  return NextResponse.json({ sent });
}
