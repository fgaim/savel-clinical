import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileText, Download, RefreshCw, ShieldCheck, Link2, XCircle, Loader2 } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader, Badge, Empty } from '@/components/ui';
import { Markdown } from '@/components/markdown';
import { When, Ago } from '@/components/when';
import { SubmitButton } from '@/components/submit-button';
import { AutoRefresh } from '@/components/auto-refresh';
import { requestSummary } from '@/clinical/actions';
import { ageOn } from '@/clinical/format';

export const metadata = { title: 'Pre-visit brief' };

const KIND_CLS: Record<string, string> = { observation: 'bg-sky-500/10 text-sky-700 dark:text-sky-300', medication: 'bg-violet-500/10 text-violet-700 dark:text-violet-300', note: 'bg-muted text-foreground', flag: 'bg-red-500/10 text-red-700 dark:text-red-300', questionnaire: 'bg-teal-500/10 text-teal-700 dark:text-teal-300', fact: 'bg-amber-500/10 text-amber-800 dark:text-amber-300' };

export default async function SummaryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ generating?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams, requireAuth('NURSE')]);
  const p = await prisma.patient.findUnique({ where: { id }, select: { id: true, givenName: true, familyName: true, birthDate: true, sex: true, region: true, diagnosisDate: true, appointments: { where: { startsAt: { gte: new Date() } }, orderBy: { startsAt: 'asc' }, take: 1 } } });
  if (!p) notFound();
  const [s, history] = await Promise.all([
    prisma.preVisitSummary.findFirst({ where: { patientId: id }, orderBy: { createdAt: 'desc' }, include: { createdBy: { select: { name: true } } } }),
    prisma.preVisitSummary.count({ where: { patientId: id } }),
  ]);
  const waiting = sp.generating && (!s || s.createdAt < new Date(Date.now() - 60_000));
  const sources = (s?.sources ?? []) as { ref: string; label: string; url: string; kind: string }[];
  const dropped = (s?.droppedClaims ?? []) as { text: string; reason: string }[];
  const share = s && s.claimsTotal ? Math.round((s.claimsLinked / s.claimsTotal) * 100) : null;
  return (
    <>
      {waiting && <AutoRefresh everyMs={3000} forMs={180_000} />}
      <PageHeader crumbs={[{ label: 'Patients', href: '/patients' }, { label: p.id, href: `/patients/${p.id}` }, { label: 'Pre-visit brief' }]} title={`Pre-visit brief: ${p.givenName} ${p.familyName}`}
        subtitle={`${p.id} · ${p.sex}, ${ageOn(p.birthDate)} years · ${p.region} · RA since ${p.diagnosisDate.getUTCFullYear()}${p.appointments[0] ? ` · next visit ${p.appointments[0].startsAt.toISOString().slice(0, 10)}` : ''}`} icon={FileText}>
        {s && <a className="btn" href={`/api/patients/${p.id}/summary/pdf`}><Download className="h-4 w-4" />PDF</a>}
        <form action={requestSummary}><input type="hidden" name="patientId" value={p.id} /><SubmitButton className="btn btn-primary" pendingText="Preparing…"><RefreshCw className="h-4 w-4" />{s ? 'Regenerate' : 'Prepare brief'}</SubmitButton></form>
      </PageHeader>

      {waiting ? (
        <div className="panel flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin text-primary" />Gathering the record, writing the brief and checking every sentence against its source…</div>
      ) : !s ? (
        <Empty icon={FileText}>No brief yet. Prepare one: it is built only from this patient’s timeline and open flags, and every sentence links to its source.</Empty>
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          <article className="panel brief-body p-6 md:p-8 xl:col-span-2">
            <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>Prepared <When date={s.createdAt} time />{s.createdBy?.name ? ` for ${s.createdBy.name}` : ''}</span>·<span>{s.model}</span>·<span>prompt {s.promptVersion}</span>
              {history > 1 && <span>· version {history}</span>}
            </div>
            <Markdown>{s.markdown}</Markdown>
            <p className="mt-6 border-t border-border pt-3 text-xs text-muted-foreground">Built only from the patient’s record and open flags. Links open the exact data point. Synthetic data; not for clinical use.</p>
          </article>
          <aside className="space-y-4">
            <section className="panel p-4">
              <h2 className="mb-3 flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4 text-primary" />Verification</h2>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-muted/50 p-2"><div className="text-xl font-semibold tabular-nums">{s.claimsTotal}</div><div className="text-[11px] text-muted-foreground">claims</div></div>
                <div className="rounded-lg bg-emerald-500/10 p-2"><div className="text-xl font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">{s.claimsLinked}</div><div className="text-[11px] text-muted-foreground">kept, sourced</div></div>
                <div className="rounded-lg bg-red-500/10 p-2"><div className="text-xl font-semibold text-red-700 tabular-nums dark:text-red-300">{s.claimsDropped}</div><div className="text-[11px] text-muted-foreground">dropped</div></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5"><Badge cls="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">100% of kept claims cite a source</Badge>{s.guardrailPassed ? <Badge cls="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">No treatment instructions</Badge> : <Badge cls="bg-amber-500/10 text-amber-800 dark:text-amber-300">Instruction removed</Badge>}{share !== null && <Badge cls="bg-muted text-foreground">{share}% of drafted claims kept</Badge>}</div>
              {dropped.length > 0 && (
                <div className="mt-4">
                  <h3 className="label mb-2 flex items-center gap-1.5"><XCircle className="h-3.5 w-3.5 text-red-600" />Removed by the verifier</h3>
                  <ul className="space-y-2 text-xs">{dropped.map((d, i) => <li key={i} className="rounded-md border border-red-500/20 bg-red-500/5 p-2"><span className="line-through decoration-red-500/60">{d.text.replace(/\[([^\]]+)\]\(R\d+\)/g, '$1')}</span><span className="mt-1 block text-muted-foreground">{d.reason}</span></li>)}</ul>
                </div>
              )}
            </section>
            <section className="panel p-4">
              <h2 className="mb-3 flex items-center gap-2 font-semibold"><Link2 className="h-4 w-4 text-primary" />Sources cited ({sources.length})</h2>
              <ul className="space-y-1.5 text-xs">
                {sources.map((x) => <li key={x.ref}><Link href={x.url} className="flex items-center gap-2 rounded-md p-1 hover:bg-muted"><Badge cls={KIND_CLS[x.kind] ?? 'bg-muted'}>{x.kind}</Badge><span className="truncate">{x.label}</span></Link></li>)}
              </ul>
            </section>
            <p className="text-center text-xs text-muted-foreground"><Ago date={s.createdAt} /> · <Link href={`/patients/${p.id}`} className="hover:text-foreground">Back to the record</Link></p>
          </aside>
        </div>
      )}
    </>
  );
}
