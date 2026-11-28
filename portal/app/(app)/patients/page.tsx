import { prisma } from '@/lib/prisma';
import { ListSearch, PageHeader } from '@/components/ui';
import { AutoForm } from '@/components/auto-form';
import { tableParams, tableView } from '@/lib/table';
import { PatientsTable, type PatientRow } from '@/components/tables/patients-table';
import type { Prisma } from '@/generated/prisma/client';

export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; region?: string; page?: string; size?: string; sort?: string; dir?: string }>;
}) {
  const sp = await searchParams;
  const tp = tableParams(sp, ['patient', 'region'], { id: 'patient', desc: false });
  const view = await tableView('patients');

  const where: Prisma.PatientWhereInput = {
    ...(sp.region ? { region: sp.region } : {}),
    ...(sp.q
      ? {
          OR: [
            { syntheticId: { contains: sp.q, mode: 'insensitive' } },
            { givenName: { contains: sp.q, mode: 'insensitive' } },
            { familyName: { contains: sp.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const orderBy: Prisma.PatientOrderByWithRelationInput =
    tp.sort?.id === 'region' ? { region: tp.dir } : { syntheticId: tp.dir };

  const [patients, total, regions] = await Promise.all([
    prisma.patient.findMany({
      where,
      include: {
        flags: { where: { status: 'OPEN' }, orderBy: { severity: 'desc' } },
        medications: { where: { status: { not: 'stopped' } }, select: { drugName: true } },
        observations: { where: { code: 'DAS28-CRP' }, orderBy: { observedAt: 'desc' }, take: 1 },
      },
      orderBy,
      skip: tp.skip,
      take: tp.size,
    }),
    prisma.patient.count({ where }),
    prisma.patient.findMany({ distinct: ['region'], select: { region: true }, orderBy: { region: 'asc' } }),
  ]);

  const rows: PatientRow[] = patients.map((p) => ({
    id: p.id,
    syntheticId: p.syntheticId,
    name: `${p.givenName} ${p.familyName}`,
    sex: p.sex,
    region: p.region,
    rfPositive: p.rfPositive,
    acpaPositive: p.acpaPositive,
    latestDas28: p.observations[0]?.valueNum ?? null,
    latestDasDate: p.observations[0]?.observedAt.toISOString().slice(0, 10) ?? null,
    meds: p.medications.map((m) => m.drugName),
    topSeverity: p.flags[0]?.severity ?? null,
    reviewCount: p.flags.filter((f) => f.severity !== 'INFO').length,
  }));

  const toolbar = (
    <>
      <ListSearch action="/patients" q={sp.q} placeholder="Search patient ID or name..." keep={{ region: sp.region }} />
      <AutoForm action="/patients" className="flex items-center gap-2">
        {sp.q && <input type="hidden" name="q" value={sp.q} />}
        <select name="region" defaultValue={sp.region ?? ''} className="input h-9 w-auto py-1 text-xs">
          <option value="">All regions</option>
          {regions.map((r) => (
            <option key={r.region} value={r.region}>{r.region}</option>
          ))}
        </select>
      </AutoForm>
    </>
  );

  return (
    <div>
      <PageHeader
        title="Synthetic RA Cohort"
        subtitle={`${total} reproducible synthetic patients across Swedish regions with multi-year longitudinal follow-up.`}
      />
      <PatientsTable data={rows} total={total} page={tp.page} pageSize={tp.size} sort={tp.sort} view={view} toolbar={toolbar} />
    </div>
  );
}
