import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ClipboardList, ShieldAlert, Users } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { Badge, Empty, ListSearch, PageHeader, Pagination, SeverityBadge, Stat, pageParam, urlWith } from '@/components/ui';
import { AutoForm } from '@/components/auto-form';
import type { FlagSeverity, FlagStatus, Prisma } from '@/generated/prisma/client';

const PAGE_SIZE = 25;

export default async function WorklistPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; rule?: string; severity?: string; drugClass?: string; region?: string; status?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const page = pageParam(sp.page);
  const statusFilter = (sp.status as FlagStatus | 'ALL' | undefined) ?? 'OPEN';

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

  const [flags, total, redCount, amberCount, patientCount, ackCount, regions] = await Promise.all([
    prisma.clinicalFlag.findMany({
      where,
      include: {
        patient: {
          include: {
            medications: { where: { status: { not: 'stopped' } }, select: { drugName: true, drugClass: true } },
          },
        },
      },
      orderBy: [{ severity: 'desc' }, { evaluatedAt: 'desc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.clinicalFlag.count({ where }),
    prisma.clinicalFlag.count({ where: { status: 'OPEN', severity: 'RED' } }),
    prisma.clinicalFlag.count({ where: { status: 'OPEN', severity: 'AMBER' } }),
    prisma.patient.count(),
    prisma.clinicalFlag.count({ where: { status: { in: ['ACKNOWLEDGED', 'DISMISSED'] } } }),
    prisma.patient.findMany({ distinct: ['region'], select: { region: true }, orderBy: { region: 'asc' } }),
  ]);

  const keep = { q: sp.q, rule: sp.rule, severity: sp.severity, drugClass: sp.drugClass, region: sp.region, status: sp.status };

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

      <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 p-3">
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
      </div>

      {flags.length === 0 ? (
        <Empty icon={ClipboardList}>No flags match the current filters.</Empty>
      ) : (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Severity</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Rule & Review Prompt</th>
                  <th className="px-4 py-3">Active Therapy</th>
                  <th className="px-4 py-3">Region</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {flags.map((f) => (
                  <tr key={f.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3 align-top">
                      <SeverityBadge severity={f.severity} compact />
                      <div className="mt-1 font-mono text-[10px] text-muted-foreground">{f.ruleId} · v{f.ruleVersion}</div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <Link href={`/patients/${f.patientId}`} className="font-medium text-foreground hover:text-primary hover:underline">
                        {f.patient.givenName} {f.patient.familyName}
                      </Link>
                      <div className="font-mono text-xs text-muted-foreground">{f.patient.syntheticId}</div>
                    </td>
                    <td className="max-w-md px-4 py-3 align-top">
                      <Link href={`/flags/${f.id}`} className="font-medium hover:text-primary hover:underline">
                        {f.title}
                      </Link>
                      <p className="mt-0.5 text-xs text-muted-foreground">{f.promptForReview}</p>
                      <div className="mt-1 flex items-center gap-2">
                        <Badge cls="bg-muted text-muted-foreground">{f.citationKey}</Badge>
                        {f.status !== 'OPEN' && <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">{f.status.toLowerCase()}</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      <div className="flex flex-wrap gap-1">
                        {f.patient.medications.map((m, idx) => (
                          <Badge key={idx} cls="bg-secondary text-secondary-foreground capitalize">{m.drugName}</Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-muted-foreground">{f.patient.region}</td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                      <div className="flex justify-end gap-1.5">
                        <Link href={`/flags/${f.id}`} className="btn px-2.5 py-1 text-xs">Review Flag</Link>
                        <Link href={`/patients/${f.patientId}`} className="btn btn-ghost px-2.5 py-1 text-xs">Timeline</Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} href={(p) => urlWith('/worklist', { ...keep, page: p })} />
    </div>
  );
}
