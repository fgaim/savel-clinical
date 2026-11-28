import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { getSetting } from '@/lib/settings';
import { correctPublication } from '@/app/actions';
import { Toast } from '@/components/toast';
import { Badge, PageHeader, Empty, Pagination, pageParam, urlWith } from '@/components/ui';
import { Ago } from '@/components/when';

export default async function Publications({ searchParams }: { searchParams: Promise<{ page?: string; published?: string; saved?: string; error?: string }> }) {
  const [user, sp, publicSite] = await Promise.all([requireAuth(), searchParams, getSetting<boolean>('public.siteEnabled')]);
  const page = pageParam(sp.page);
  const [pubs, total] = await Promise.all([prisma.publication.findMany({ orderBy: { publishedAt: 'desc' }, take: 20, skip: (page - 1) * 20 }), prisma.publication.count()]);
  return (
    <>
      <PageHeader title="Publications" subtitle="Public fact-checks and articles on /p. Corrections and retractions are logged publicly.">
        {publicSite ? <Link className="btn" href="/p" target="_blank">Open public site ↗</Link> : hasRole(user.role, 'ADMIN') ? <Link className="btn" href="/admin/config/publishing">Public site is off · turn on</Link> : <span className="rounded-lg bg-muted px-3 py-1.5 text-sm text-muted-foreground">Public site is off</span>}
      </PageHeader>
      {sp.published && <Toast>Published to the public site.</Toast>}
      {sp.saved && <Toast>Publication updated.</Toast>}
      {sp.error && <Toast variant="error">{sp.error === 'note' ? 'Please enter a correction or retraction note.' : 'Could not update publication.'}</Toast>}
      {!pubs.length && <Empty>Nothing published yet. Approve a rebuttal or article draft, then an editor publishes it from the item page.</Empty>}
      <ul className="space-y-3">
        {pubs.map((p) => (
          <li key={p.id} className="panel p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Link className="font-medium hover:underline" href={`/p/fact-checks/${p.slug}`} target="_blank">{p.title}</Link>
              <Badge cls={p.status === 'PUBLISHED' ? 'bg-emerald-500/15' : 'bg-red-500/15'}>{p.status.toLowerCase()}</Badge>
              <span className="muted text-xs"><Ago date={p.publishedAt} /> · {(p.corrections as unknown[]).length} corrections</span>
            </div>
            <p className="muted mt-1 text-sm">{p.summary}</p>
            {hasRole(user.role, 'EDITOR') && p.status === 'PUBLISHED' && (
              <form action={correctPublication} className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="id" value={p.id} />
                <input className="input max-w-md flex-1" name="note" placeholder="Correction note (shown publicly)" required />
                <button className="btn">Add correction</button>
                <button className="btn btn-danger" name="retract" value="1">Retract</button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <Pagination page={page} pageSize={20} total={total} href={(p) => urlWith('/publications', { page: p })} />
    </>
  );
}
