import Link from 'next/link';
import { HeartHandshake } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { getSetting } from '@/lib/settings';
import { reviewCommunityMember } from '@/app/actions';
import { Badge, PageHeader, Empty, Pagination, pageParam, urlWith } from '@/components/ui';
import { notFound } from 'next/navigation';
import type { MemberStatus } from '@/generated/prisma/client';
import { Ago } from '@/components/when';

const PAGE = 30;

/** Moderation of directory sign-ups. The workspace directory (/community) shows approved members only. */
export default async function CommunityModeration({ searchParams }: { searchParams: Promise<{ tab?: string; page?: string }> }) {
  if (!(await getSetting<boolean>('community.enabled'))) notFound(); // optional feature, off by default
  const sp = await searchParams;
  const status: MemberStatus = sp.tab === 'approved' ? 'APPROVED' : 'PENDING';
  const page = pageParam(sp.page);
  const [members, total, pending, approved, publicSite] = await Promise.all([
    prisma.communityMember.findMany({ where: { status }, orderBy: { createdAt: 'desc' }, take: PAGE, skip: (page - 1) * PAGE }),
    prisma.communityMember.count({ where: { status } }),
    prisma.communityMember.count({ where: { status: 'PENDING' } }),
    prisma.communityMember.count({ where: { status: 'APPROVED' } }),
    getSetting<boolean>('public.siteEnabled'),
  ]);
  const tabs: [string, string, number][] = [['', 'Awaiting review', pending], ['approved', 'Approved', approved]];
  return (
    <>
      <PageHeader title="Community sign-ups" subtitle="People join the opt-in directory through the public sign-up page. Approve them to list them in the workspace directory; remove deletes the entry." icon={HeartHandshake}>
        <Link className="btn" href="/community">Open directory</Link>
      </PageHeader>
      {!publicSite && <p className="mb-4 rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">The public site is off, so nobody can sign up right now. Turn it on in <Link className="text-primary hover:underline" href="/admin/config/publishing">Configuration → Publishing</Link>.</p>}
      <div className="mb-4 flex gap-1">
        {tabs.map(([k, label, n]) => (
          <Link key={k} href={urlWith('/admin/community', { tab: k || undefined })} className={`rounded-lg px-3 py-1.5 text-sm ${(sp.tab ?? '') === k ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{label} <span className="tabular-nums opacity-70">{n}</span></Link>
        ))}
      </div>
      {!members.length ? <Empty icon={HeartHandshake}>{status === 'PENDING' ? 'No sign-ups awaiting review.' : 'No approved members yet.'}</Empty> : (
        <ul className="space-y-2">
          {members.map((m) => (
            <li key={m.id} className="panel flex flex-wrap items-start gap-3 p-4 text-sm">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><span className="font-medium">{m.displayName}</span>{m.status === 'PENDING' && <Badge cls="bg-amber-500/15 text-amber-700 dark:text-amber-300">pending</Badge>}</div>
                <div className="text-muted-foreground">{m.field}{m.location ? ` · ${m.location}` : ''} · signed up <Ago date={m.createdAt} /></div>
                {m.bio && <p className="mt-1">{m.bio}</p>}
                <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
                  {m.link && <a className="underline" href={m.link} target="_blank" rel="noopener noreferrer">profile ↗</a>}
                  <span>{m.contactEmail}{m.contactVisible ? ' (shown to the team)' : ' (hidden from the team)'}</span>
                </div>
              </div>
              <form action={reviewCommunityMember} className="flex gap-1">
                <input type="hidden" name="id" value={m.id} />
                {m.status === 'PENDING' && <button className="btn btn-primary" name="decision" value="approve">Approve</button>}
                <button className="btn" name="decision" value="remove">Remove</button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={page} pageSize={PAGE} total={total} href={(p) => urlWith('/admin/community', { tab: sp.tab, page: p })} />
    </>
  );
}
