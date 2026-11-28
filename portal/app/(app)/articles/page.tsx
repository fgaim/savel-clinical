import Link from 'next/link';
import { FileDown, FileText } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { byline } from '@/lib/articles';
import { ARTICLE_DATE } from '@/lib/article-report';
import { Badge, PageHeader, Empty, Pagination, pageParam, urlWith } from '@/components/ui';

const PAGE = 20;

/** Articles (E209): the team's long-form pieces, newest first. */
export default async function Articles({ searchParams }: { searchParams: Promise<{ page?: string; status?: string }> }) {
  const [sp] = await Promise.all([searchParams, requireAuth()]);
  const page = pageParam(sp.page);
  const where = sp.status === 'DRAFT' || sp.status === 'APPROVED' ? { status: sp.status as 'DRAFT' | 'APPROVED' } : {};
  const [articles, total] = await Promise.all([
    prisma.article.findMany({ where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: PAGE, skip: (page - 1) * PAGE, select: { id: true, title: true, dek: true, authors: true, date: true, status: true } }),
    prisma.article.count({ where }),
  ]);
  return (
    <>
      <PageHeader title="Articles" subtitle="Long-form articles by the team, with every source linked. Read here, listen, or download as PDF." icon={FileText} />
      <div className="mb-4 flex gap-1">
        {[['', 'All'], ['DRAFT', 'Drafts'], ['APPROVED', 'Approved']].map(([k, label]) => (
          <Link key={k} href={urlWith('/articles', { status: k || undefined })} className={`rounded-lg px-3 py-1.5 text-sm ${(sp.status ?? '') === k ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{label}</Link>
        ))}
      </div>
      {!articles.length ? <Empty icon={FileText}>No articles yet. Articles are written in the repository&apos;s articles/ folder and appear here after the next deployment.</Empty> : (
        <ul className="space-y-2">
          {articles.map((a) => (
            <li key={a.id} className="panel flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {a.status === 'APPROVED'
                    ? <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">approved</Badge>
                    : <span title="An editor approves it before it is shared"><Badge cls="bg-amber-500/15 text-amber-700 dark:text-amber-300">draft</Badge></span>}
                  <Link className="font-medium hover:text-primary" href={`/articles/${a.id}`}>{a.title}</Link>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">{byline(a.authors)} · {ARTICLE_DATE.format(a.date)}</p>
                {a.dek && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{a.dek}</p>}
              </div>
              <a href={`/api/articles/${a.id}/pdf`} className="btn h-8" title="Download PDF"><FileDown className="h-4 w-4" />PDF</a>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={page} pageSize={PAGE} total={total} href={(p) => urlWith('/articles', { status: sp.status, page: p })} />
    </>
  );
}
