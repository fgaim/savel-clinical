import Link from 'next/link';
import { Users, X, UserPlus } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader, Pagination, pageParam, urlWith, ActivityBadge, SeverityBadge, Badge, Empty } from '@/components/ui';
import { AutoForm } from '@/components/auto-form';
import { SearchInput } from '@/components/search-input';
import { Toast } from '@/components/toast';
import { PatientStatusBadge } from '@/components/clinical/patient-status';
import { ageOn, dasCategory, drugLabel } from '@/clinical/format';
import type { Prisma } from '@/generated/prisma/client';

export const metadata = { title: 'Patients' };
const PAGE = 30;

export default async function Patients({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; mine?: string; cls?: string; activity?: string; status?: string; saved?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth('NURSE')]);
  const page = pageParam(sp.page);
  const q = sp.q?.trim();
  // Latest-activity filter uses the latest DAS28-CRP per patient (one SQL pass).
  let activityIds: string[] | undefined;
  if (sp.activity) {
    const rows = await prisma.$queryRaw<{ patientId: string; v: number }[]>`SELECT DISTINCT ON ("patientId") "patientId", "valueNum" AS v FROM "Observation" WHERE code = 'DAS28-CRP' AND status = 'final' ORDER BY "patientId", "observedAt" DESC`;
    activityIds = rows.filter((r) => dasCategory(r.v) === sp.activity).map((r) => r.patientId);
  }
  // Monitored records by default; closed and entered-in-error ones on request.
  const status = sp.status === 'closed' ? { status: 'INACTIVE' as const } : sp.status === 'error' ? { status: 'ENTERED_IN_ERROR' as const } : sp.status === 'all' ? {} : { status: 'ACTIVE' as const };
  const where: Prisma.PatientWhereInput = {
    ...status,
    ...(q ? { OR: [{ id: { contains: q, mode: 'insensitive' } }, { givenName: { contains: q, mode: 'insensitive' } }, { familyName: { contains: q, mode: 'insensitive' } }, { region: { contains: q, mode: 'insensitive' } }] } : {}),
    ...(sp.mine ? { primaryClinicianId: user.id } : {}),
    ...(sp.cls ? { medications: { some: { endDate: null, status: { not: 'stopped' }, drugClass: sp.cls } } } : {}),
    ...(activityIds ? { id: { in: activityIds } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.patient.findMany({
      where, orderBy: { id: 'asc' }, take: PAGE, skip: (page - 1) * PAGE,
      select: {
        id: true, givenName: true, familyName: true, birthDate: true, sex: true, region: true, diagnosisDate: true, status: true, origin: true, primaryClinician: { select: { name: true } },
        observations: { where: { status: 'final', code: 'DAS28-CRP' }, orderBy: { observedAt: 'desc' }, take: 1, select: { valueNum: true, observedAt: true } },
        medications: { where: { endDate: null, status: { not: 'stopped' } }, select: { drugName: true, drugClass: true } },
        flags: { where: { status: 'OPEN', severity: { not: 'INFO' } }, select: { ruleId: true, severity: true } },
        appointments: { where: { startsAt: { gte: new Date() } }, orderBy: { startsAt: 'asc' }, take: 1, select: { startsAt: true } },
      },
    }),
    prisma.patient.count({ where }),
  ]);
  const params = { q, mine: sp.mine, cls: sp.cls, activity: sp.activity, status: sp.status };
  const filtered = Object.values(params).some(Boolean);
  return (
    <>
      {sp.saved === 'purged' && <Toast>Record deleted. The audit log keeps that it existed and why.</Toast>}
      <PageHeader title="Patients" subtitle={`${total.toLocaleString()} ${sp.status === 'closed' ? 'closed' : sp.status === 'error' ? 'entered-in-error' : sp.status === 'all' ? '' : 'monitored '}synthetic patients with rheumatoid arthritis.`} icon={Users}>
        <Link href="/patients/new" className="btn btn-primary"><UserPlus className="h-4 w-4" />Register patient</Link>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <AutoForm action="/patients" className="flex flex-wrap items-center gap-2">
          {sp.mine && <input type="hidden" name="mine" value="1" />}
          <select name="status" defaultValue={sp.status ?? ''} className="input h-9 w-auto py-1" aria-label="Record status"><option value="">Monitored</option><option value="closed">Closed</option><option value="error">Entered in error</option><option value="all">All records</option></select>
          <SearchInput className="input h-9 w-64" type="search" name="q" value={sp.q} placeholder="Name, SYN-RA id or region" aria-label="Search patients" />
          <select name="activity" defaultValue={sp.activity ?? ''} className="input h-9 w-auto py-1" aria-label="Latest activity"><option value="">Any activity</option><option value="remission">Remission</option><option value="low">Low</option><option value="moderate">Moderate</option><option value="high">High</option></select>
          <select name="cls" defaultValue={sp.cls ?? ''} className="input h-9 w-auto py-1" aria-label="Drug class"><option value="">Any therapy</option><option value="bDMARD">On a biologic</option><option value="tsDMARD">On a JAK inhibitor</option><option value="glucocorticoid">On glucocorticoids</option></select>
        </AutoForm>
        {user.role !== 'NURSE' && <Link href={urlWith('/patients', { ...params, mine: sp.mine ? undefined : '1' })} className={`btn h-9 ${sp.mine ? 'border-primary/40 bg-primary/10 text-primary' : ''}`}>My patients</Link>}
        {filtered && <Link href="/patients" className="btn btn-ghost h-9 text-xs"><X className="h-3.5 w-3.5" />Clear</Link>}
      </div>
      {!rows.length ? <Empty icon={Users}>No patients match.</Empty> : (
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground"><th className="p-3 font-medium">Patient</th><th className="p-3 font-medium">Disease activity</th><th className="p-3 font-medium">Current therapy</th><th className="p-3 font-medium">Open flags</th><th className="p-3 font-medium">Region</th><th className="p-3 font-medium">Clinician</th><th className="p-3 font-medium">Next visit</th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const das = p.observations[0]?.valueNum ?? null;
                return (
                  <tr key={p.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-muted/30">
                    <td className="p-3"><Link href={`/patients/${p.id}`} className="font-medium hover:text-primary">{p.givenName} {p.familyName}</Link>{p.status !== 'ACTIVE' && <span className="ml-2"><PatientStatusBadge status={p.status} /></span>}<div className="text-xs text-muted-foreground">{p.id} · {ageOn(p.birthDate)} y · {p.sex[0]?.toUpperCase()} · RA since {p.diagnosisDate.getUTCFullYear()}</div></td>
                    <td className="p-3"><ActivityBadge category={dasCategory(das)} value={das} /></td>
                    <td className="p-3"><div className="flex max-w-xs flex-wrap gap-1">{p.medications.map((m) => <Badge key={m.drugName} cls={m.drugClass === 'bDMARD' || m.drugClass === 'tsDMARD' ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300' : m.drugClass === 'glucocorticoid' ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300' : 'bg-muted text-foreground'}>{drugLabel(m.drugName)}</Badge>)}</div></td>
                    <td className="p-3"><div className="flex flex-wrap gap-1">{p.flags.length ? p.flags.map((f) => <SeverityBadge key={f.ruleId} severity={f.severity}>{f.ruleId}</SeverityBadge>) : <span className="text-xs text-muted-foreground">none</span>}</div></td>
                    <td className="p-3 text-xs">{p.region}</td>
                    <td className="p-3 text-xs">{p.primaryClinician?.name ?? '—'}</td>
                    <td className="p-3 text-xs tabular-nums whitespace-nowrap">{p.appointments[0]?.startsAt.toISOString().slice(0, 10) ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pageSize={PAGE} total={total} href={(n) => urlWith('/patients', { ...params, page: n })} />
    </>
  );
}
