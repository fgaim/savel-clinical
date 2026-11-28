import Link from 'next/link';
import { HeartHandshake, Search } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { PageHeader, Empty, Pagination, pageParam, urlWith } from '@/components/ui';
import { getSetting } from '@/lib/settings';
import { notFound } from 'next/navigation';
import type { Prisma } from '@/generated/prisma/client';
import { AutoForm } from '@/components/auto-form';
import { Ago } from '@/components/when';

const PAGE = 30;

/** The opt-in directory as the team sees it: approved members only. Moderation is in the Admin area. */
export default async function CommunityDirectory({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  if (!(await getSetting<boolean>('community.enabled'))) notFound(); // optional feature, off by default
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const page = pageParam(sp.page);
  const where: Prisma.CommunityMemberWhereInput = { status: 'APPROVED', ...(sp.q ? { OR: [{ displayName: { contains: sp.q, mode: 'insensitive' } }, { field: { contains: sp.q, mode: 'insensitive' } }, { location: { contains: sp.q, mode: 'insensitive' } }] } : {}) };
  const isAdmin = hasRole(user.role, 'ADMIN');
  const [members, total, pending] = await Promise.all([
    prisma.communityMember.findMany({ where, orderBy: { displayName: 'asc' }, take: PAGE, skip: (page - 1) * PAGE }),
    prisma.communityMember.count({ where }),
    isAdmin ? prisma.communityMember.count({ where: { status: 'PENDING' } }) : Promise.resolve(0),
  ]);
  return (
    <>
      <PageHeader title="Community" subtitle="Eritreans who chose to be listed: their field, where they are, and how to reach them. Opt-in, and separate from monitoring data." icon={HeartHandshake}>
        {isAdmin && <Link className="btn" href="/admin/community">Review sign-ups{pending ? ` (${pending})` : ''}</Link>}
      </PageHeader>
      <AutoForm className="panel mb-4 flex flex-wrap items-center gap-2 p-2" action="/community">
        <div className="relative min-w-56 flex-1"><Search className="absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" /><input className="input pl-9" name="q" defaultValue={sp.q} placeholder="Search name, field, location…" /></div>
      </AutoForm>
      {!members.length ? <Empty icon={HeartHandshake}>{sp.q ? 'No members match.' : 'No members listed yet. People join through the public sign-up page while the public site is on.'}</Empty> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {members.map((m) => (
            <li key={m.id} className="panel p-4 text-sm">
              <div className="font-medium">{m.displayName}</div>
              <div className="text-muted-foreground">{m.field}{m.location ? ` · ${m.location}` : ''}</div>
              {m.bio && <p className="mt-2">{m.bio}</p>}
              <div className="mt-2 flex flex-wrap gap-3 text-xs">
                {m.link && <a className="underline" href={m.link} target="_blank" rel="noopener noreferrer">profile ↗</a>}
                {m.contactVisible && <a className="underline" href={`mailto:${m.contactEmail}`}>{m.contactEmail}</a>}
                <span className="text-muted-foreground">joined <Ago date={m.createdAt} /></span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={page} pageSize={PAGE} total={total} href={(p) => urlWith('/community', { q: sp.q, page: p })} />
    </>
  );
}
