/**
 * Web push to the devices people turned alerts on for (E158). Used for what cannot wait for the
 * next look at erena: a post triage sends to Flag that is urgent (incitement, dehumanization, or
 * high significance). Off unless the VAPID keys are configured. Never throws: a failed push must
 * not fail the triage that raised it. A device the push service reports gone is forgotten.
 */
import { sendNotification, setVapidDetails } from 'web-push';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { createLogger } from '@/lib/logger';

const log = createLogger('push');

export type PushMessage = { title: string; body?: string; url?: string; tag?: string };

let configured = false;
function ready(): boolean {
  if (!config.push.enabled()) return false;
  if (!configured) {
    setVapidDetails(config.push.subject(), config.push.publicKey(), config.push.privateKey());
    configured = true;
  }
  return true;
}

/** Send to every device of these people (or, with `null`, of everyone who turned alerts on). */
export async function sendPush(userIds: string[] | null, msg: PushMessage): Promise<number> {
  if (!ready()) return 0;
  try {
    const subs = await prisma.pushSubscription.findMany({
      where: { ...(userIds ? { userId: { in: userIds } } : {}), user: { status: 'ACTIVE' } },
    });
    const payload = JSON.stringify({ title: msg.title, body: msg.body?.slice(0, 240), url: msg.url ?? '/notifications', tag: msg.tag });
    let sent = 0;
    for (const s of subs) {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, urgency: 'high' });
        await prisma.pushSubscription.update({ where: { id: s.id }, data: { lastSentAt: new Date() } });
        sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        else log.warn({ status, err: (e as Error).message }, 'push failed');
      }
    }
    return sent;
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'push failed');
    return 0;
  }
}

/** A Flag post that should reach people now, not at their next visit. */
export function urgentFlag(r: { harm: string; significance: number }): boolean {
  return r.harm === 'INCITEMENT' || r.harm === 'DEHUMANIZATION' || r.significance >= 7;
}
