import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Newspaper } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader, Stat } from '@/components/ui';
import { Markdown } from '@/components/markdown';
import { When } from '@/components/when';
import type { BriefStats } from '@/clinical/briefs';

/** Patient ids in the brief become links to their records. */
const linkPatients = (md: string) => md.replace(/\b(SYN-RA-\d{4})\b(?![^[]*\])/g, '[$1](/patients/$1)');

export default async function BriefPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }] = await Promise.all([params, requireAuth('NURSE')]);
  const b = await prisma.clinicBrief.findUnique({ where: { id } });
  if (!b) notFound();
  const s = b.stats as unknown as BriefStats;
  const opened = s.opened?.reduce((a, o) => a + o.n, 0) ?? 0;
  return (
    <>
      <PageHeader crumbs={[{ label: 'Clinic briefs', href: '/briefs' }, { label: b.periodEnd.toISOString().slice(0, 10) }]} title={b.title} subtitle={<>Week <When date={b.periodStart} /> – <When date={b.periodEnd} />{b.model ? ` · written with ${b.model}` : ' · written by code'}</>} icon={Newspaper} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="New flags" value={opened} hint={`${s.opened?.filter((o) => o.severity === 'RED').reduce((a, o) => a + o.n, 0) ?? 0} red`} href="/worklist" />
        <Stat label="Resolved" value={s.resolved ?? 0} hint="conditions that cleared" />
        <Stat label="Reached target" value={s.reachedTarget?.length ?? 0} hint={`${s.lostTarget?.length ?? 0} moved out of target`} />
        <Stat label="Visits next week" value={s.visitsNextWeek ?? 0} hint={`${s.visitsWithRedFlags ?? 0} with a red flag`} href="/today" />
      </div>
      <article className="panel brief-body max-w-4xl p-6 md:p-8"><Markdown>{linkPatients(b.markdown)}</Markdown></article>
      <p className="mt-3 text-xs text-muted-foreground">Figures are computed by code from the flags and the record; the model only writes the prose. <Link className="text-primary hover:underline" href="/briefs">All briefs</Link></p>
    </>
  );
}
