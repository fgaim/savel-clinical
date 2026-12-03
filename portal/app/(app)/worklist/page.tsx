import Link from 'next/link';
import { ListTodo, Bookmark, X } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { tableParams, tableView } from '@/lib/table';
import { PageHeader, urlWith, SeverityBadge } from '@/components/ui';
import { Toast } from '@/components/toast';
import { AutoForm } from '@/components/auto-form';
import { SearchInput } from '@/components/search-input';
import { reviewReasonText } from '@/clinical/dismissal';
import { WorklistTable, type WorklistRow } from '@/components/tables/worklist-table';
import { worklistWhere, type WorklistFilters } from '@/clinical/worklist';
import { saveView, deleteView } from '@/clinical/actions';
import { ageOn, dasCategory, drugLabel, RULE_SHORT } from '@/clinical/format';
import type { Prisma } from '@/generated/prisma/client';

export const metadata = { title: 'Worklist' };

const REGIONS = ['Stockholm', 'Västra Götaland', 'Skåne', 'Östergötland', 'Uppsala', 'Jönköping', 'Halland', 'Örebro', 'Västerbotten', 'Dalarna', 'Gävleborg', 'Värmland', 'Västmanland', 'Norrbotten', 'Södermanland', 'Kalmar', 'Västernorrland'];

type SP = WorklistFilters & { page?: string; size?: string; sort?: string; dir?: string; saved?: string; n?: string };

export default async function Worklist({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth('NURSE')]);
  const t = tableParams(sp, ['patient', 'severity', 'onset', 'region'], null);
  const f: WorklistFilters = { q: sp.q, severity: sp.severity, rule: sp.rule, cls: sp.cls, region: sp.region, status: sp.status, mine: sp.mine, assigned: sp.assigned };
  const where = worklistWhere(f, user.id);
  const orderBy: Prisma.ClinicalFlagOrderByWithRelationInput[] = t.sort?.id === 'patient' ? [{ patient: { familyName: t.dir } }] : t.sort?.id === 'onset' ? [{ onsetAt: t.dir }] : t.sort?.id === 'region' ? [{ patient: { region: t.dir } }] : t.sort?.id === 'severity' ? [{ severity: t.dir }, { openedAt: 'desc' }] : [{ severity: 'desc' }, { openedAt: 'desc' }, { onsetAt: 'asc' }];
  const [flags, total, counts, views, view] = await Promise.all([
    prisma.clinicalFlag.findMany({
      where, orderBy, take: t.size, skip: t.skip,
      include: {
        _count: { select: { comments: true } },
        assignees: { include: { user: { select: { name: true } } } },
        patient: { select: { id: true, givenName: true, familyName: true, birthDate: true, sex: true, region: true, primaryClinician: { select: { name: true } }, medications: { where: { endDate: null, status: { not: 'stopped' } }, select: { drugName: true, drugClass: true } }, observations: { where: { status: 'final', code: 'DAS28-CRP' }, orderBy: { observedAt: 'desc' }, take: 1, select: { valueNum: true } } } },
      },
    }),
    prisma.clinicalFlag.count({ where }),
    prisma.clinicalFlag.groupBy({ by: ['ruleId', 'severity'], where: worklistWhere({ ...f, rule: undefined, severity: undefined }, user.id), _count: true }),
    prisma.savedView.findMany({ where: { userId: user.id, scope: 'worklist' }, orderBy: { createdAt: 'asc' } }),
    tableView('worklist', ['clinician']),
  ]);
  const rows: WorklistRow[] = flags.map((fl) => ({
    id: fl.id, patientId: fl.patient.id, patient: `${fl.patient.givenName} ${fl.patient.familyName}`, age: ageOn(fl.patient.birthDate), sex: fl.patient.sex, region: fl.patient.region, clinician: fl.patient.primaryClinician?.name ?? null,
    severity: fl.severity, status: fl.status, reason: fl.status === 'DISMISSED' ? reviewReasonText(fl.reviewReasonCode, fl.reviewReason) : null, ruleId: fl.ruleId, ruleVersion: fl.ruleVersion, title: fl.title, prompt: fl.promptForReview, citation: fl.citationKey,
    onset: fl.onsetAt?.toISOString() ?? null, opened: fl.openedAt.toISOString(), das: fl.patient.observations[0]?.valueNum ?? null, category: dasCategory(fl.patient.observations[0]?.valueNum),
    therapy: [...fl.patient.medications].sort((a, b) => (a.drugClass === 'glucocorticoid' ? 1 : 0) - (b.drugClass === 'glucocorticoid' ? 1 : 0)).map((m) => drugLabel(m.drugName)),
    assignees: fl.assignees.map((a) => a.user.name ?? '').filter(Boolean), comments: fl._count.comments,
  }));
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
  const link = (over: Partial<WorklistFilters>) => urlWith('/worklist', { ...f, ...over, page: undefined });
  const ruleCount = (r: string) => counts.filter((c) => c.ruleId === r).reduce((s, c) => s + c._count, 0);
  const sevCount = (s: string) => counts.filter((c) => c.severity === s).reduce((a, c) => a + c._count, 0);
  const filtered = Object.values(f).some(Boolean);

  return (
    <>
      <PageHeader title="Worklist" subtitle="Patients flagged for review, most severe and most recent first. Every flag links to the data, rule version and guideline that produced it." icon={ListTodo} />
      {sp.saved && <Toast>{`${sp.n ?? ''} flag${sp.n === '1' ? '' : 's'} ${sp.saved === 'snooze' ? 'snoozed' : 'acknowledged'}.`}</Toast>}

      <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-12">
        {(['R3', 'R7', 'R10', 'R9', 'R6', 'R2', 'R4', 'R5', 'R11', 'R12', 'R8'] as const).map((r) => (
          <Link key={r} href={link({ rule: f.rule === r ? undefined : r })} className={`panel p-3 transition-colors hover:border-primary/40 ${f.rule === r ? 'ring-2 ring-primary' : ''}`}>
            <div className="text-[11px] font-semibold text-muted-foreground">{r}</div>
            <div className="mt-0.5 text-xl font-semibold tabular-nums">{ruleCount(r)}</div>
            <div className="truncate text-[11px] text-muted-foreground">{RULE_SHORT[r]}</div>
          </Link>
        ))}
        <Link href={link({ rule: undefined, severity: undefined })} className={`panel p-3 transition-colors hover:border-primary/40 ${!f.rule && !f.severity ? 'ring-2 ring-primary' : ''}`}>
          <div className="text-[11px] font-semibold text-muted-foreground">All</div>
          <div className="mt-0.5 flex items-baseline gap-2 text-xl font-semibold tabular-nums">{sevCount('RED') + sevCount('AMBER')}</div>
          <div className="flex gap-1 text-[11px] text-muted-foreground"><span className="text-red-600">{sevCount('RED')} red</span>·<span className="text-amber-600">{sevCount('AMBER')} amber</span></div>
        </Link>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <AutoForm action="/worklist" className="flex flex-wrap items-center gap-2">
          {Object.entries(f).filter(([k, v]) => v && k !== 'q' && !['severity', 'cls', 'region', 'status'].includes(k)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <SearchInput className="input h-9 w-56" type="search" name="q" value={sp.q} placeholder="Patient name or SYN-RA id" aria-label="Search patients" />
          <select name="severity" defaultValue={f.severity ?? ''} className="input h-9 w-auto py-1" aria-label="Severity"><option value="">Red + amber</option><option value="RED">Red only</option><option value="AMBER">Amber only</option><option value="INFO">Info (activity)</option></select>
          <select name="cls" defaultValue={f.cls ?? ''} className="input h-9 w-auto py-1" aria-label="Drug class"><option value="">All drug classes</option><option value="csDMARD">On csDMARD</option><option value="bDMARD">On bDMARD</option><option value="tsDMARD">On tsDMARD (JAKi)</option><option value="glucocorticoid">On glucocorticoid</option></select>
          <select name="region" defaultValue={f.region ?? ''} className="input h-9 w-auto py-1" aria-label="Region"><option value="">All regions</option>{REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}</select>
          <select name="status" defaultValue={f.status ?? ''} className="input h-9 w-auto py-1" aria-label="Status"><option value="">Open</option><option value="ACKNOWLEDGED">Acknowledged</option><option value="SNOOZED">Snoozed</option><option value="DISMISSED">Dismissed</option><option value="RESOLVED">Resolved</option><option value="all">Any status</option></select>
        </AutoForm>
        <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-sm">
          <Link href={link({ mine: undefined, assigned: undefined })} className={`rounded-md px-2.5 py-1 ${!f.mine && !f.assigned ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:text-foreground'}`}>Everyone</Link>
          {user.role !== 'NURSE' && <Link href={link({ mine: '1', assigned: undefined })} className={`rounded-md px-2.5 py-1 ${f.mine ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:text-foreground'}`}>My patients</Link>}
          <Link href={link({ assigned: '1', mine: undefined })} className={`rounded-md px-2.5 py-1 ${f.assigned ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:text-foreground'}`}>Assigned to me</Link>
        </div>
        {filtered && <Link href="/worklist" className="btn btn-ghost h-9 text-xs"><X className="h-3.5 w-3.5" />Clear</Link>}
      </div>

      {(views.length > 0 || filtered) && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          <Bookmark className="h-3.5 w-3.5 text-muted-foreground" />
          {views.map((v) => (
            <span key={v.id} className="inline-flex items-center rounded-full border border-border bg-card">
              <Link href={`/worklist?${v.query}`} className="py-1 pr-1 pl-2.5 hover:text-primary">{v.name}</Link>
              <form action={deleteView}><input type="hidden" name="id" value={v.id} /><button className="px-1.5 text-muted-foreground hover:text-destructive" aria-label={`Delete view ${v.name}`}>×</button></form>
            </span>
          ))}
          {filtered && (
            <form action={saveView} className="inline-flex items-center gap-1">
              <input type="hidden" name="scope" value="worklist" /><input type="hidden" name="query" value={query} />
              <input name="name" required maxLength={60} placeholder="Save this view as…" className="input h-7 w-40 py-0 text-xs" />
              <button className="btn h-7 px-2 text-xs">Save</button>
            </form>
          )}
        </div>
      )}

      <WorklistTable rows={rows} total={total} page={t.page} pageSize={t.size} sort={t.sort} view={view} filters={f as Record<string, string | undefined>} back={`/worklist${query ? `?${query}` : ''}`}
        toolbar={<span className="text-xs text-muted-foreground">{total.toLocaleString()} flag{total === 1 ? '' : 's'}{f.severity ? <> · <SeverityBadge severity={f.severity as 'RED'} /></> : ''}</span>} />
    </>
  );
}
