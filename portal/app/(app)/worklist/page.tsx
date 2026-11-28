import { AlertTriangle, CheckCircle2, ShieldAlert, Users } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { ListSearch, PageHeader, Stat, urlWith } from '@/components/ui';
import { AutoForm } from '@/components/auto-form';
import { tableParams, tableView } from '@/lib/table';
import { WorklistTable, type WorklistRow } from '@/components/tables/worklist-table';
import type { FlagSeverity, FlagStatus, Prisma } from '@/generated/prisma/client';

export default async function WorklistPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; rule?: string; severity?: string; drugClass?: string; region?: string; status?: string; page?: string; size?: string; sort?: string; dir?: string }>;
}) {
  const sp = await searchParams;
  const statusFilter = (sp.status as FlagStatus | 'ALL' | undefined) ?? 'OPEN';
  const tp = tableParams(sp, ['severity', 'patient', 'region'], { id: 'severity', desc: true });
  const view = await tableView('worklist');

  const where: Prisma.ClinicalFlagWhereInput = {
    ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
    ...(sp.severity ? { severity: sp.severity as FlagSeverity } : { severity: { in: ['RED', 'AMBER'] } }),
    ...(sp.rule ? { ruleId: sp.rule } : {}),
    patient: {
      ...(sp.region ? { region: sp.region } : {}),
      ...(sp.drugClass ? { medications: { some: { drugClass: sp.drugClass, status: { not: 'stopped' } } } } : {}),
      ...(sp.q
        ? {
            OR: [
              { syntheticId: { contains: sp.q, mode: 'insensitive' } },
              { givenName: { contains: sp.q, mode: 'insensitive' } },
              { familyName: { contains: sp.q, mode: 'insensitive' } },
              { region: { contains: sp.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
  };

  const orderBy: Prisma.ClinicalFlagOrderByWithRelationInput[] =
    tp.sort?.id === 'patient'
      ? [{ patient: { familyName: tp.dir } }]
      : tp.sort?.id === 'region'
        ? [{ patient: { region: tp.dir } }]
        : [{ severity: tp.dir }, { evaluatedAt: 'desc' }];

  const [flags, total, redCount, amberCount, patientCount, ackCount, regions] = await Promise.all([
    prisma.clinicalFlag.findMany({
      where,
      include: {
        patient: {
          include: {
            medications: { where: { status: { not: 'stopped' } }, select: { drugName: true } },
          },
        },
      },
      orderBy,
      skip: tp.skip,
      take: tp.size,
    }),
    prisma.clinicalFlag.count({ where }),
    prisma.clinicalFlag.count({ where: { status: 'OPEN', severity: 'RED' } }),
    prisma.clinicalFlag.count({ where: { status: 'OPEN', severity: 'AMBER' } }),
    prisma.patient.count(),
    prisma.clinicalFlag.count({ where: { status: { in: ['ACKNOWLEDGED', 'DISMISSED'] } } }),
    prisma.patient.findMany({ distinct: ['region'], select: { region: true }, orderBy: { region: 'asc' } }),
  ]);

  const rows: WorklistRow[] = flags.map((f) => ({
    id: f.id,
    severity: f.severity,
    ruleId: f.ruleId,
    ruleVersion: f.ruleVersion,
    title: f.title,
    promptForReview: f.promptForReview,
    citationKey: f.citationKey,
    status: f.status,
    patientId: f.patientId,
    syntheticId: f.patient.syntheticId,
    patientName: `${f.patient.givenName} ${f.patient.familyName}`,
    region: f.patient.region,
    meds: f.patient.medications.map((m) => m.drugName),
    evaluatedAt: f.evaluatedAt.toISOString(),
  }));

  const toolbar = (
    <>
      <ListSearch action="/worklist" q={sp.q} placeholder="Search patient ID, name, region..." keep={{ rule: sp.rule, severity: sp.severity, drugClass: sp.drugClass, region: sp.region, status: sp.status }} />
      <AutoForm action="/worklist" className="flex flex-wrap items-center gap-2">
        {sp.q && <input type="hidden" name="q" value={sp.q} />}
        <select name="severity" defaultValue={sp.severity ?? ''} className="input h-9 w-auto py-1 text-xs">
          <option value="">Red + Amber</option>
          <option value="RED">Red only</option>
          <option value="AMBER">Amber only</option>
          <option value="INFO">Green (Info)</option>
        </select>
        <select name="rule" defaultValue={sp.rule ?? ''} className="input h-9 w-auto py-1 text-xs">
          <option value="">All rules</option>
          {['R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8'].map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select name="drugClass" defaultValue={sp.drugClass ?? ''} className="input h-9 w-auto py-1 text-xs">
          <option value="">All drug classes</option>
          <option value="csDMARD">csDMARD</option>
          <option value="bDMARD">bDMARD</option>
          <option value="tsDMARD">tsDMARD</option>
          <option value="glucocorticoid">Glucocorticoid</option>
        </select>
        <select name="region" defaultValue={sp.region ?? ''} className="input h-9 w-auto py-1 text-xs">
          <option value="">All Swedish regions</option>
          {regions.map((r) => (
            <option key={r.region} value={r.region}>{r.region}</option>
          ))}
        </select>
        <select name="status" defaultValue={statusFilter} className="input h-9 w-auto py-1 text-xs">
          <option value="OPEN">Open</option>
          <option value="ACKNOWLEDGED">Acknowledged</option>
          <option value="DISMISSED">Dismissed</option>
          <option value="ALL">All statuses</option>
        </select>
      </AutoForm>
    </>
  );

  return (
    <div>
      <PageHeader
        title="Clinical Worklist"
        subtitle="Deterministic review prompts prioritized by severity and recency. Every flag links to its triggering timeline data and EULAR/EMA citation."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Red · High Priority" value={redCount} tone="text-red-600 dark:text-red-400" icon={ShieldAlert} href={urlWith('/worklist', { severity: 'RED' })} hint="Under-treatment, overdue safety labs, post-taper flare" />
        <Stat label="Amber · Review" value={amberCount} tone="text-amber-600 dark:text-amber-400" icon={AlertTriangle} href={urlWith('/worklist', { severity: 'AMBER' })} hint="Tapering review, GC duration, data gaps" />
        <Stat label="Synthetic Cohort" value={patientCount} icon={Users} href="/patients" hint="Longitudinal RA patients" />
        <Stat label="Reviewed Flags" value={ackCount} tone="text-emerald-600 dark:text-emerald-400" icon={CheckCircle2} href={urlWith('/worklist', { status: 'ALL' })} hint="Acknowledged or dismissed (audited)" />
      </div>

      <WorklistTable data={rows} total={total} page={tp.page} pageSize={tp.size} sort={tp.sort} view={view} toolbar={toolbar} />
    </div>
  );
}
