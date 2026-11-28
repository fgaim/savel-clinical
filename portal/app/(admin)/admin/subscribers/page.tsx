import Link from 'next/link';
import { Mail } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { Toast } from '@/components/toast';
import { PageHeader, urlWith } from '@/components/ui';
import { subscriberRow } from '@/lib/subscriber-labels';
import { SubscriberReviewTable } from '@/components/tables/subscribers-table';
import { tableParams, tableView } from '@/lib/table';
import type { Prisma } from '@/generated/prisma/client';

/**
 * Admin review of the subscriber list (E150): entries editors disabled and people who left.
 * Deleting removes the address from erena for good; the audit log keeps who did it.
 */
export default async function SubscriberReview({ searchParams }: { searchParams: Promise<{ page?: string; size?: string; removed?: string; sort?: string; dir?: string; bulk?: string; n?: string }> }) {
  await requireAuth('ADMIN');
  const sp = await searchParams;
  const where = { status: { in: ['DISABLED', 'UNSUBSCRIBED'] as ('DISABLED' | 'UNSUBSCRIBED')[] } };
  const t = tableParams(sp, ['name', 'status', 'added']);
  const d = t.dir;
  const orderBy: Prisma.SubscriberOrderByWithRelationInput[] = t.sort?.id === 'name' ? [{ name: { sort: d, nulls: 'last' } }, { email: d }] : t.sort?.id === 'status' ? [{ status: d }] : t.sort?.id === 'added' ? [{ createdAt: d }] : [{ disabledAt: { sort: 'desc', nulls: 'last' } }, { unsubscribedAt: 'desc' }];
  const [subs, total, view] = await Promise.all([
    prisma.subscriber.findMany({ where, orderBy, take: t.size, skip: t.skip, include: { invitedBy: { select: { name: true, email: true } }, disabledBy: { select: { name: true, email: true } } } }),
    prisma.subscriber.count({ where }),
    tableView('subscriber-review'),
  ]);
  return (
    <>
      <PageHeader title="Subscribers: review" subtitle="Entries an editor disabled and people who unsubscribed. Delete removes the address from erena for good. Editors manage the list itself in the workspace." icon={Mail}>
        <Link className="btn" href="/subscribers">Open the list</Link>
      </PageHeader>
      {sp.removed && <Toast>{`${sp.removed} was deleted.`}</Toast>}
      {sp.bulk && <Toast>{`${sp.n} deleted.`}</Toast>}
      <SubscriberReviewTable rows={subs.map(subscriberRow)} total={total} page={t.page} pageSize={t.size} sort={t.sort} view={view} filters={{}} back={urlWith('/admin/subscribers', { sort: sp.sort, dir: sp.dir, size: sp.size })} />
    </>
  );
}
