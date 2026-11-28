import Link from 'next/link';
import { Newspaper, Play } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { runSchedule } from '@/app/actions';
import { PageHeader, Empty } from '@/components/ui';
import { When } from '@/components/when';
import { Toast } from '@/components/toast';
import type { BriefStats } from '@/clinical/briefs';

export const metadata = { title: 'Clinic briefs' };

export default async function Briefs({ searchParams }: { searchParams: Promise<{ ran?: string }> }) {
  const [user, sp] = await Promise.all([requireAuth('NURSE'), searchParams]);
  const briefs = await prisma.clinicBrief.findMany({ orderBy: { createdAt: 'desc' }, take: 52 });
  return (
    <>
      <PageHeader title="Clinic briefs" subtitle="Every Monday: what changed across the cohort in the past week. Code computes every figure; the model only writes around them." icon={Newspaper}>
        {hasRole(user.role, 'ADMIN') && <form action={runSchedule}><input type="hidden" name="key" value="brief-weekly" /><button className="btn"><Play className="h-4 w-4" />Write one now</button></form>}
      </PageHeader>
      {sp.ran && <Toast variant="info">A brief is being written. Refresh in a minute.</Toast>}
      {!briefs.length ? <Empty icon={Newspaper}>No briefs yet. The first one is written on Monday morning.</Empty> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {briefs.map((b) => {
            const s = b.stats as unknown as BriefStats;
            const newRed = s.opened?.filter((o) => o.severity === 'RED').reduce((a, o) => a + o.n, 0) ?? 0;
            return (
              <Link key={b.id} href={`/briefs/${b.id}`} className="panel group p-4 transition-colors hover:border-primary/40">
                <div className="text-xs text-muted-foreground"><When date={b.periodStart} /> – <When date={b.periodEnd} /></div>
                <div className="mt-1 font-semibold group-hover:text-primary">{b.title}</div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-red-500/10 p-2"><div className="text-lg font-semibold text-red-700 tabular-nums dark:text-red-300">{newRed}</div><div className="text-[10px] text-muted-foreground">new red</div></div>
                  <div className="rounded-lg bg-emerald-500/10 p-2"><div className="text-lg font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">{s.reachedTarget?.length ?? 0}</div><div className="text-[10px] text-muted-foreground">reached target</div></div>
                  <div className="rounded-lg bg-muted p-2"><div className="text-lg font-semibold tabular-nums">{s.visitsNextWeek ?? 0}</div><div className="text-[10px] text-muted-foreground">visits next week</div></div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
