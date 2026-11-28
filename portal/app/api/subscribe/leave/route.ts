import { leaveMemberBriefs, setSubscription } from '@/lib/subscribers';
import { audit } from '@/lib/audit';

/**
 * RFC 8058 one-click unsubscribe: mail providers POST here from the List-Unsubscribe header.
 * `t`: a subscriber leaves the list. `u` and `k`: a member turns off that kind of brief email.
 */
export async function POST(req: Request) {
  const sp = new URL(req.url).searchParams;
  const u = sp.get('u');
  if (u) {
    const kind = sp.get('k') === 'weekly' ? 'weekly' : 'daily';
    const user = await leaveMemberBriefs(u, kind);
    if (user) await audit(user.id, kind === 'daily' ? 'user.email_briefs' : 'user.email_weekly_brief', `user:${user.id}`, { on: false, via: 'one-click' });
    return new Response(null, { status: user ? 200 : 404 });
  }
  const s = await setSubscription(sp.get('t') ?? '', 'leave');
  if (s) await audit(null, 'subscriber.leave', `subscriber:${s.id}`, { via: 'one-click' });
  return new Response(null, { status: s ? 200 : 404 });
}
