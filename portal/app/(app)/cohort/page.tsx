import Link from 'next/link';
import { ChartColumnBig, Target, Scale, FlaskConical, Pill, Users } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader, Stat, SectionPanel } from '@/components/ui';
import { EChart } from '@/components/clinical/echart';
import { RULE_SHORT } from '@/clinical/format';

export const metadata = { title: 'Cohort insights' };

const COLORS = { remission: '#059669', low: '#0284c7', moderate: '#d97706', high: '#dc2626' };

/**
 * Cohort insights: the clinic's population view. Treat-to-target attainment over time, activity by
 * region, therapy mix, safety-monitoring compliance and tapering-review opportunities. Every figure
 * is computed from the record by SQL; nothing here comes from a model.
 */
export default async function Cohort() {
  await requireAuth('CLINICIAN');
  const [t2t, latest, therapy, monitored, r6, r4, flagsByRule, byClinician, total] = await Promise.all([
    prisma.$queryRaw<{ month: Date; patients: number; at_target: number; remission: number }[]>`
      WITH months AS (SELECT generate_series(date_trunc('month', now()) - interval '23 months', date_trunc('month', now()), interval '1 month') + interval '1 month' - interval '1 day' AS m),
      latest AS (
        SELECT months.m, o."patientId", o."valueNum"
        FROM months CROSS JOIN LATERAL (
          SELECT DISTINCT ON ("patientId") "patientId", "valueNum" FROM "Observation"
          WHERE code = 'DAS28-CRP' AND status = 'final' AND "observedAt" <= months.m AND "observedAt" > months.m - interval '12 months'
          ORDER BY "patientId", "observedAt" DESC
        ) o
      )
      SELECT m AS month, count(*)::int AS patients, count(*) FILTER (WHERE "valueNum" <= 3.2)::int AS at_target, count(*) FILTER (WHERE "valueNum" < 2.6)::int AS remission FROM latest GROUP BY m ORDER BY m`,
    prisma.$queryRaw<{ region: string; cat: string; n: number }[]>`
      WITH l AS (SELECT DISTINCT ON ("patientId") "patientId", "valueNum" FROM "Observation" WHERE code = 'DAS28-CRP' AND status = 'final' ORDER BY "patientId", "observedAt" DESC)
      SELECT p.region, CASE WHEN l."valueNum" < 2.6 THEN 'remission' WHEN l."valueNum" <= 3.2 THEN 'low' WHEN l."valueNum" <= 5.1 THEN 'moderate' ELSE 'high' END AS cat, count(*)::int AS n
      FROM l JOIN "Patient" p ON p.id = l."patientId" WHERE p.status = 'ACTIVE' GROUP BY 1, 2`,
    prisma.$queryRaw<{ grp: string; n: number }[]>`
      WITH cur AS (SELECT m."patientId", array_agg(DISTINCT m."drugClass") AS cls FROM "MedicationStatement" m JOIN "Patient" p ON p.id = m."patientId" WHERE m."endDate" IS NULL AND m.status <> 'stopped' AND p.status = 'ACTIVE' GROUP BY 1)
      SELECT CASE WHEN 'tsDMARD' = ANY(cls) THEN 'JAK inhibitor' WHEN 'bDMARD' = ANY(cls) THEN 'Biologic' WHEN 'csDMARD' = ANY(cls) THEN 'csDMARD only' ELSE 'Glucocorticoid only' END AS grp, count(*)::int AS n FROM cur GROUP BY 1`,
    prisma.patient.count({ where: { status: 'ACTIVE', medications: { some: { endDate: null, status: { not: 'stopped' }, drugClass: { in: ['csDMARD', 'bDMARD', 'tsDMARD'] } } } } }),
    prisma.clinicalFlag.count({ where: { ruleId: 'R6', status: { in: ['OPEN', 'ACKNOWLEDGED', 'SNOOZED'] } } }),
    prisma.clinicalFlag.findMany({ where: { ruleId: 'R4', status: { in: ['OPEN', 'ACKNOWLEDGED', 'SNOOZED'] } }, select: { computedValues: true } }),
    prisma.clinicalFlag.groupBy({ by: ['ruleId', 'severity'], where: { status: 'OPEN', severity: { not: 'INFO' } }, _count: true }),
    prisma.$queryRaw<{ name: string; red: number; amber: number; patients: number }[]>`
      SELECT u.name, count(f.id) FILTER (WHERE f.severity = 'RED' AND f.status = 'OPEN')::int AS red, count(f.id) FILTER (WHERE f.severity = 'AMBER' AND f.status = 'OPEN')::int AS amber, count(DISTINCT p.id)::int AS patients
      FROM "User" u JOIN "Patient" p ON p."primaryClinicianId" = u.id LEFT JOIN "ClinicalFlag" f ON f."patientId" = p.id GROUP BY u.name ORDER BY u.name`,
    prisma.patient.count({ where: { status: 'ACTIVE' } }),
  ]);
  const now = t2t.at(-1);
  const year = t2t.at(-13);
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const regions = [...new Set(latest.map((l) => l.region))].sort((a, b) => latest.filter((l) => l.region === b).reduce((s, l) => s + l.n, 0) - latest.filter((l) => l.region === a).reduce((s, l) => s + l.n, 0));
  const drugsR4 = new Map<string, number>();
  for (const f of r4) { const d = String((f.computedValues as { drug?: string }).drug ?? 'other'); drugsR4.set(d, (drugsR4.get(d) ?? 0) + 1); }
  const months = (r4.reduce((s, f) => s + Number((f.computedValues as { remissionMonths?: number }).remissionMonths ?? 0), 0) / Math.max(1, r4.length)).toFixed(1);
  const rules = ['R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12'];

  return (
    <>
      <PageHeader title="Cohort insights" subtitle={`The clinic at a glance: ${total.toLocaleString()} synthetic patients. Every figure is computed from the record; none comes from a model.`} icon={ChartColumnBig} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="At target" value={`${pct(now?.at_target ?? 0, now?.patients ?? 0)}%`} hint={`remission or low activity · ${year ? `${pct(now?.at_target ?? 0, now?.patients ?? 0) - pct(year.at_target, year.patients) >= 0 ? '+' : ''}${pct(now?.at_target ?? 0, now?.patients ?? 0) - pct(year.at_target, year.patients)} pts in 12 months` : ''}`} icon={Target} tone="text-emerald-600" />
        <Stat label="In remission" value={`${pct(now?.remission ?? 0, now?.patients ?? 0)}%`} hint="DAS28-CRP < 2.6, assessed in the last 12 months" icon={Target} />
        <Stat label="Tapering-review candidates" value={r4.length} hint={`mean ${months} months in remission on full-dose advanced therapy`} icon={Scale} href="/worklist?rule=R4" tone="text-amber-700 dark:text-amber-400" />
        <Stat label="Safety-lab compliance" value={`${100 - pct(r6, monitored)}%`} hint={`${r6} of ${monitored} monitored patients overdue`} icon={FlaskConical} href="/worklist?rule=R6" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <SectionPanel icon={Target} title="Treat-to-target over 24 months" text="Share of patients assessed in the previous 12 months whose latest DAS28-CRP was at target." className="xl:col-span-2">
          <EChart label="Treat-to-target attainment by month" height={300} option={{
            grid: { left: 44, right: 16, top: 30, bottom: 30 },
            legend: { top: 0, right: 0 },
            tooltip: { trigger: 'axis' },
            xAxis: { type: 'category', data: t2t.map((r) => new Date(r.month).toISOString().slice(0, 7)) },
            yAxis: { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } },
            series: [
              { name: 'At target (≤ 3.2)', type: 'line', smooth: true, symbol: 'none', areaStyle: { opacity: 0.12 }, lineStyle: { width: 2.5 }, color: '#0d9488', data: t2t.map((r) => pct(r.at_target, r.patients)) },
              { name: 'Remission (< 2.6)', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, color: '#059669', data: t2t.map((r) => pct(r.remission, r.patients)) },
            ],
          }} />
        </SectionPanel>
        <SectionPanel icon={Pill} title="Therapy mix" text="Current treatment, by most advanced class.">
          <EChart label="Current therapy mix" height={300} option={{
            tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
            legend: { bottom: 0 },
            series: [{ type: 'pie', radius: ['45%', '72%'], center: ['50%', '45%'], itemStyle: { borderRadius: 6, borderWidth: 2, borderColor: 'transparent' }, label: { show: false }, data: therapy.map((t) => ({ name: t.grp, value: t.n, itemStyle: { color: { 'csDMARD only': '#0284c7', Biologic: '#7c3aed', 'JAK inhibitor': '#c026d3', 'Glucocorticoid only': '#ea580c' }[t.grp] } })) }],
          }} />
        </SectionPanel>

        <SectionPanel icon={Users} title="Disease activity by region" text="Latest DAS28-CRP category per patient." className="xl:col-span-2">
          <EChart label="Disease activity by region" height={340} option={{
            grid: { left: 110, right: 16, top: 30, bottom: 20 },
            legend: { top: 0, right: 0 },
            tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
            xAxis: { type: 'value' },
            yAxis: { type: 'category', data: regions, inverse: true },
            series: (['remission', 'low', 'moderate', 'high'] as const).map((c) => ({ name: c[0]!.toUpperCase() + c.slice(1), type: 'bar', stack: 'a', barWidth: 14, color: COLORS[c], data: regions.map((r) => latest.find((l) => l.region === r && l.cat === c)?.n ?? 0) })),
          }} />
        </SectionPanel>
        <SectionPanel icon={Scale} title="Tapering-review candidates" text="Full-dose advanced therapy in sustained remission (R4), by drug.">
          <EChart label="Tapering review candidates by drug" height={340} option={{
            grid: { left: 96, right: 24, top: 10, bottom: 20 },
            tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
            xAxis: { type: 'value' },
            yAxis: { type: 'category', data: [...drugsR4.keys()].sort((a, b) => drugsR4.get(a)! - drugsR4.get(b)!) },
            series: [{ type: 'bar', barWidth: 14, color: '#d97706', itemStyle: { borderRadius: [0, 4, 4, 0] }, label: { show: true, position: 'right', fontSize: 11 }, data: [...drugsR4.keys()].sort((a, b) => drugsR4.get(a)! - drugsR4.get(b)!).map((d) => drugsR4.get(d)) }],
          }} />
          <Link href="/worklist?rule=R4" className="mt-2 inline-block text-xs text-primary hover:underline">Review them in the worklist</Link>
        </SectionPanel>

        <SectionPanel icon={ChartColumnBig} title="Open flags by rule" text="Red and amber review prompts across the cohort." className="xl:col-span-2">
          <EChart label="Open flags by rule" height={260} option={{
            grid: { left: 40, right: 16, top: 30, bottom: 50 },
            legend: { top: 0, right: 0 },
            tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
            xAxis: { type: 'category', data: rules.map((r) => `${r} ${RULE_SHORT[r]}`), axisLabel: { interval: 0, rotate: 18, fontSize: 10 } },
            yAxis: { type: 'value' },
            series: (['RED', 'AMBER'] as const).map((s) => ({ name: s === 'RED' ? 'Red' : 'Amber', type: 'bar', stack: 's', barWidth: 26, color: s === 'RED' ? '#dc2626' : '#d97706', data: rules.map((r) => flagsByRule.find((f) => f.ruleId === r && f.severity === s)?._count ?? 0) })),
          }} />
        </SectionPanel>
        <SectionPanel icon={Users} title="By clinician" text="Open flags on each clinician's patients.">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-2 font-medium">Clinician</th><th className="py-2 text-right font-medium">Patients</th><th className="py-2 text-right font-medium">Red</th><th className="py-2 text-right font-medium">Amber</th></tr></thead>
            <tbody>{byClinician.map((c) => <tr key={c.name} className="border-b border-border/60 last:border-0"><td className="py-2">{c.name}</td><td className="py-2 text-right tabular-nums">{c.patients}</td><td className="py-2 text-right text-red-600 tabular-nums">{c.red}</td><td className="py-2 text-right text-amber-600 tabular-nums">{c.amber}</td></tr>)}</tbody>
          </table>
        </SectionPanel>
      </div>
    </>
  );
}
