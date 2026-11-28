import { prisma } from '@/lib/prisma';
import { leaveSubscription } from '@/app/actions';
import { SubscribeShell } from '../page-shell';

export const dynamic = 'force-dynamic';

/**
 * Unsubscribe from a brief email. `t`: a subscriber (no account) leaves the list. `u` and `k`: a
 * member turns off the daily brief or the weekly digest. A visit only asks: mail scanners open
 * links, so the change waits for the button.
 */
export default async function Leave({ searchParams }: { searchParams: Promise<{ t?: string; u?: string; k?: string; done?: string }> }) {
  const sp = await searchParams;
  if (sp.u !== undefined) {
    const kind = sp.k === 'weekly' ? 'weekly' : 'daily';
    const what = kind === 'daily' ? 'the daily brief' : 'the weekly digest';
    const user = sp.u.length <= 100 ? await prisma.user.findUnique({ where: { unsubscribeToken: sp.u }, select: { email: true, emailBriefs: true, emailWeeklyBrief: true } }) : null;
    const on = user && (kind === 'daily' ? user.emailBriefs : user.emailWeeklyBrief);
    return (
      <SubscribeShell title="Turn off erena.fyi emails">
        {!user ? <p className="text-sm text-red-600">This link is not valid.</p>
          : !on || sp.done ? <p className="text-sm">Done: {user.email} will not receive {what} by email any more. To turn it back on, sign in to erena and open Settings → Notifications.</p>
          : (
            <form action={leaveSubscription} className="space-y-3">
              <p className="text-sm">Stop sending {what} to <b>{user.email}</b>?</p>
              <input type="hidden" name="u" value={sp.u} />
              <input type="hidden" name="k" value={kind} />
              <button className="btn btn-primary w-full justify-center">Unsubscribe</button>
            </form>
          )}
      </SubscribeShell>
    );
  }
  const s = sp.t && sp.t.length <= 100 ? await prisma.subscriber.findUnique({ where: { token: sp.t }, select: { email: true, status: true } }) : null;
  return (
    <SubscribeShell title="Stop erena.fyi emails">
      {!s ? <p className="text-sm text-red-600">This link is not valid.</p>
        : s.status === 'UNSUBSCRIBED' || sp.done ? <p className="text-sm">Done: {s.email} will not receive any more briefings. If this was a mistake, ask the person who invited you.</p>
        : (
          <form action={leaveSubscription} className="space-y-3">
            <p className="text-sm">Stop sending briefings to <b>{s.email}</b>?</p>
            <input type="hidden" name="t" value={sp.t} />
            <button className="btn btn-primary w-full justify-center">Unsubscribe</button>
          </form>
        )}
    </SubscribeShell>
  );
}
