import { prisma } from '@/lib/prisma';
import { confirmSubscription } from '@/app/actions';
import { SubscribeShell } from '../page-shell';

export const dynamic = 'force-dynamic';

/** Opt-in: the invitation links here; the button (not the link) confirms, so mail scanners cannot. */
export default async function Confirm({ searchParams }: { searchParams: Promise<{ t?: string; done?: string }> }) {
  const sp = await searchParams;
  const s = sp.t && sp.t.length <= 100 ? await prisma.subscriber.findUnique({ where: { token: sp.t }, select: { email: true, status: true, daily: true, weekly: true } }) : null;
  const what = s ? [s.weekly && 'the weekly community rollup', s.daily && 'the daily situation brief'].filter(Boolean).join(' and ') : '';
  return (
    <SubscribeShell title="erena.fyi briefings">
      {!s || s.status === 'DISABLED' ? <p className="text-sm text-red-600">This link is not valid. Ask the person who invited you for a new one.</p>
        : s.status === 'ACTIVE' || sp.done ? <p className="text-sm">You are subscribed. {what ? `You will receive ${what} at ${s.email}.` : ''} Every email has a link to stop them.</p>
        : (
          <form action={confirmSubscription} className="space-y-3">
            <p className="text-sm">Send {what || 'the briefings'} to <b>{s.email}</b>? They summarise what is being said about Eritrea and Eritreans, which claims are false and why, and what deserves to be shared.</p>
            <input type="hidden" name="t" value={sp.t} />
            <button className="btn btn-primary w-full justify-center">Yes, subscribe me</button>
          </form>
        )}
    </SubscribeShell>
  );
}
