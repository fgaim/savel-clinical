import Link from 'next/link';
import { Users } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { Badge, Empty, ListSearch, PageHeader, Pagination, SeverityBadge, pageParam, urlWith } from '@/components/ui';
import { AutoForm } from '@/components/auto-form';
import type { Prisma } from '@/generated/prisma/client';

const PAGE_SIZE = 25;

export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; region?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const page = pageParam(sp.page);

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

  const [patients, total, regions] = await Promise.all([
    prisma.patient.findMany({
      where,
      include: {
        flags: { where: { status: 'OPEN' }, orderBy: { severity: 'desc' } },
        medications: { where: { status: { not: 'stopped' } }, select: { drugName: true, drugClass: true } },
        observations: { where: { code: 'DAS28-CRP' }, orderBy: { observedAt: 'desc' }, take: 1 },
      },
      orderBy: { syntheticId: 'asc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.patient.count({ where }),
    prisma.patient.findMany({ distinct: ['region'], select: { region: true }, orderBy: { region: 'asc' } }),
  ]);

  return (
    <div>
      <PageHeader
        title="Synthetic RA Cohort"
        subtitle={`${total} reproducible synthetic patients across Swedish regions with multi-year longitudinal follow-up.`}
      />

      <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 p-3">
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
      </div>

      {patients.length === 0 ? (
        <Empty icon={Users}>No synthetic patients found.</Empty>
      ) : (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Region</th>
                  <th className="px-4 py-3">Serology</th>
                  <th className="px-4 py-3">Latest DAS28-CRP</th>
                  <th className="px-4 py-3">Active Therapy</th>
                  <th className="px-4 py-3">Open Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {patients.map((p) => {
                  const latestDas = p.observations[0];
                  const topFlag = p.flags[0];
                  return (
                    <tr key={p.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <Link href={`/patients/${p.id}`} className="font-medium hover:text-primary hover:underline">
                          {p.givenName} {p.familyName}
                        </Link>
                        <div className="font-mono text-xs text-muted-foreground">{p.syntheticId} · {p.sex}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{p.region}</td>
                      <td className="px-4 py-3 text-xs">
                        <div className="flex gap-1">
                          {p.rfPositive && <Badge cls="bg-secondary text-secondary-foreground">RF+</Badge>}
                          {p.acpaPositive && <Badge cls="bg-secondary text-secondary-foreground">ACPA+</Badge>}
                          {!p.rfPositive && !p.acpaPositive && <span className="text-muted-foreground">Seronegative</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">
                        {latestDas?.valueNum != null ? (
                          <span>
                            <strong>{latestDas.valueNum.toFixed(2)}</strong>
                            <span className="ml-1.5 text-muted-foreground">({latestDas.observedAt.toISOString().slice(0, 10)})</span>
                          </span>
                        ) : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap gap-1">
                          {p.medications.map((m, idx) => (
                            <Badge key={idx} cls="bg-muted text-muted-foreground capitalize">{m.drugName}</Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {topFlag ? (
                          <div className="flex items-center gap-1.5">
                            <SeverityBadge severity={topFlag.severity} compact />
                            <span className="text-xs text-muted-foreground">{p.flags.filter((f) => f.severity !== 'INFO').length} review</span>
                          </div>
                        ) : <span className="text-xs text-muted-foreground">None</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} href={(p) => urlWith('/patients', { q: sp.q, region: sp.region, page: p })} />
    </div>
  );
}
