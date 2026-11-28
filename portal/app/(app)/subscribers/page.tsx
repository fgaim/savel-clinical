import Link from 'next/link';
import { Mail, UserPlus } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { addSubscriber, updateSubscriber, bulkSubscribers } from '@/app/actions';
import { subscriberWhere } from '@/lib/subscribers';
import { SubscribersTable, type SubscriberRow } from '@/components/tables/subscribers-table';
import { tableParams, tableView } from '@/lib/table';
import { subscriberRow } from '@/lib/subscriber-labels';
import { Toast } from '@/components/toast';
import { Badge, Empty, PageHeader, Pagination, SectionPanel, ListSearch, pageParam, timeAgo, urlWith } from '@/components/ui';
import { SUBSCRIBER_STATUS } from '@/lib/subscriber-labels';
import type { Prisma, SubscriberStatus } from '@/generated/prisma/client';

const PAGE = 25;
const TABS: [string, string, SubscriberStatus[] | null][] = [
  ['', 'All', null], ['active', 'Subscribed', ['ACTIVE']], ['invited', 'Invited', ['INVITED']], ['disabled', 'Disabled', ['DISABLED']], ['left', 'Unsubscribed', ['UNSUBSCRIBED']],
];
const ERRORS: Record<string, string> = {
  choice: 'Choose at least one briefing: the weekly rollup, the daily brief or both.',
  empty: 'Add an email address.',
  invalid: 'That is not an email address.',
};
const who = (u: { name: string | null; email: string } | null) => u?.name || u?.email || 'someone';

/**
 * The extended community list (E142, E150): people who receive briefings by email and never sign
 * in. Editors add people, change what they get, and disable them; admins delete entries after
 * review (Admin → Subscribers). Every change is in the audit log.
 */
export default async function Subscribers({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; page?: string; size?: string; error?: string; added?: string; skipped?: string; invalid?: string; removed?: string; sort?: string; dir?: string; bulk?: string; n?: string }> }) {
  const [user, sp] = await Promise.all([requireAuth('EDITOR'), searchParams]);
  const admin = hasRole(user.role, 'ADMIN');
  const tab = TABS.find(([k]) => k === (sp.tab ?? '')) ?? TABS[0];
  const q = sp.q?.trim();
  const where: Prisma.SubscriberWhereInput = subscriberWhere({ tab: tab[0], q });
  // Server-side sorting and paging; newest first by default.
  const t = tableParams(sp, ['name', 'status', 'added'], { id: 'added', desc: true });
  const d = t.dir;
  const orderBy: Prisma.SubscriberOrderByWithRelationInput[] = t.sort?.id === 'name' ? [{ name: { sort: d, nulls: 'last' } }, { email: d }] : t.sort?.id === 'status' ? [{ status: d }, { createdAt: 'desc' }] : [{ createdAt: d }];
  const listUrl = urlWith('/subscribers', { tab: sp.tab, q: sp.q, sort: sp.sort, dir: sp.dir, size: sp.size });
  const [subs, total, byStatus, view] = await Promise.all([
    prisma.subscriber.findMany({ where, orderBy, take: t.size, skip: t.skip, include: { invitedBy: { select: { name: true, email: true } }, disabledBy: { select: { name: true, email: true } } } }),
    prisma.subscriber.count({ where }),
    prisma.subscriber.groupBy({ by: ['status'], _count: true }),
    tableView('subscribers'),
  ]);
  const count = (statuses: SubscriberStatus[] | null) => byStatus.filter((r) => !statuses || statuses.includes(r.status)).reduce((a, r) => a + r._count, 0);
  const back = <input type="hidden" name="back" value={listUrl} />;
  const rows: SubscriberRow[] = subs.map((s) => subscriberRow(s));
  return (
    <>
      <PageHeader title="Subscribers" subtitle="People who receive the briefings by email and never sign in: diaspora leaders, academics, community members. Each one confirms the invitation, and every email has a link to stop. The weekly rollup reaches them after an editor approves it; the daily brief goes to those who chose it." icon={Mail}>
        {admin && <Link className="btn" href="/admin/subscribers">Review deletions</Link>}
      </PageHeader>
      {sp.error && <Toast variant="error">{ERRORS[sp.error] ?? 'That did not work.'}</Toast>}
      {sp.added !== undefined && <Toast>{`${sp.added} invited.`}{Number(sp.skipped) ? ` ${sp.skipped} already on the list.` : ''}{Number(sp.invalid) ? ` ${sp.invalid} line${sp.invalid === '1' ? ' was' : 's were'} not an email address.` : ''}</Toast>}
      {sp.removed && <Toast>{`${sp.removed} was deleted.`}</Toast>}
      {sp.bulk && <Toast>{`${sp.n} subscriber${sp.n === '1' ? '' : 's'} ${({ resend: 'invited again', disable: 'disabled', enable: 'enabled' } as Record<string, string>)[sp.bulk] ?? 'updated'}.`}</Toast>}

      <SectionPanel icon={UserPlus} title="Invite someone" text="They receive an invitation and are subscribed only when they confirm it.">
        <form action={addSubscriber} className="space-y-3">
          {back}
          <div className="grid gap-2 sm:grid-cols-3">
            <input className="input" name="name" placeholder="Name" maxLength={120} />
            <input className="input" name="email" type="email" placeholder="Email" maxLength={200} />
            <input className="input" name="affiliation" placeholder="Affiliation, as they state it (optional)" maxLength={200} />
          </div>
          <details className="text-sm">
            <summary className="disclosure">Add multiple people at once</summary>
            <textarea name="list" rows={4} className="input mt-2 w-full font-mono text-sm" placeholder={'One per line: an email, Name <email>, or email, Name\nAster Tesfay <aster@example.org>'} />
            <p className="muted mt-1 text-xs">When this box has text, it is used instead of the fields above.</p>
          </details>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="weekly" defaultChecked />Weekly community rollup</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="daily" />Daily situation brief</label>
            <button className="btn btn-primary ml-auto">Send invitation</button>
          </div>
        </form>
      </SectionPanel>

      <div className="mt-6 mb-3 flex flex-wrap items-center gap-1">
        {TABS.map(([k, label, statuses]) => (
          <Link key={k} href={urlWith('/subscribers', { tab: k || undefined, q: sp.q })} className={`rounded-lg px-3 py-1.5 text-sm ${tab[0] === k ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{label} <span className="tabular-nums opacity-70">{count(statuses)}</span></Link>
        ))}
      </div>
      <SubscribersTable rows={rows} total={total} page={t.page} pageSize={t.size} sort={t.sort} view={view} filters={{ tab: sp.tab, q: sp.q }} back={listUrl}
        toolbar={<ListSearch action="/subscribers" q={sp.q} placeholder="Search name, email, affiliation" keep={{ tab: sp.tab }} />} />
    </>
  );
}
