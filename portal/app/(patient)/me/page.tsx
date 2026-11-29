import Link from 'next/link';
import { HeartPulse, Pill, CalendarDays, Droplet, ClipboardList, NotebookPen, ArrowRight, Info } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { Toast } from '@/components/toast';
import { EChart } from '@/components/clinical/echart';
import { dasCategory, drugLabel } from '@/clinical/format';
import { t, fmtDate, type Locale } from '@/clinical/portal/i18n';
import { QUESTIONNAIRES } from '@/clinical/portal/questionnaires';
import { loadDrugMonitoring } from '@/clinical/config-loader';

export const metadata = { title: 'My health' };

const CAT_CLS = { remission: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', low: 'bg-sky-500/10 text-sky-700 dark:text-sky-300', moderate: 'bg-amber-500/10 text-amber-800 dark:text-amber-300', high: 'bg-red-500/10 text-red-700 dark:text-red-300' };

/**
 * The patient's own record in plain language. Patients never see flags, rule output or risk
 * scores: only their measurements, medicines, visits, and what they reported themselves.
 */
export default async function MyHealth({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  const [user, sp] = await Promise.all([requireAuth('PATIENT'), searchParams]);
  const L = (user.locale === 'sv' ? 'sv' : 'en') as Locale;
  if (!user.patientId) return <p className="text-sm text-muted-foreground">This account is not linked to a patient record yet.</p>;
  const p = await prisma.patient.findUniqueOrThrow({
    where: { id: user.patientId },
    include: {
      observations: { where: { status: 'final', code: { in: ['DAS28-CRP', 'HAQ-DI', 'PAIN-VAS'] }, observedAt: { gte: new Date(Date.now() - 3 * 365 * 86_400_000) } }, orderBy: { observedAt: 'asc' } },
      medications: { where: { endDate: null, status: { not: 'stopped' } }, orderBy: { startDate: 'asc' } },
      appointments: { where: { startsAt: { gte: new Date() }, status: 'booked' }, orderBy: { startsAt: 'asc' }, take: 1, include: { clinician: { select: { name: true } } } },
      questionnaires: { orderBy: { submittedAt: 'desc' }, take: 5 },
    },
  });
  const lastLab = await prisma.observation.findFirst({ where: { status: 'final', patientId: p.id, category: 'safety_lab' }, orderBy: { observedAt: 'desc' } });
  const dm = loadDrugMonitoring();
  const interval = Math.min(...p.medications.map((m) => dm.drugs[m.drugName]?.interval_days ?? Infinity));
  const das = p.observations.filter((o) => o.code === 'DAS28-CRP' && o.provenance !== 'patient_reported');
  const last = das.at(-1);
  const cat = dasCategory(last?.valueNum);
  return (
    <>
      {sp.submitted && <Toast>{t(L, 'thanks')}</Toast>}
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t(L, 'hello')} {p.givenName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t(L, 'subtitle')}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="panel p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 font-semibold"><HeartPulse className="h-4 w-4 text-primary" />{t(L, 'activity')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t(L, 'activityExplain')}</p>
          {last && cat && (
            <p className="mt-3 text-base">{t(L, 'lastVisitScore', { date: fmtDate(last.observedAt, L), value: last.valueNum!.toFixed(1) })} <span className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${CAT_CLS[cat]}`}>{t(L, cat)}</span></p>
          )}
          <div className="mt-4">
            <div className="label mb-1">{t(L, 'trend')}</div>
            <EChart label="Disease activity over time" height={220} option={{
              grid: { left: 32, right: 12, top: 12, bottom: 24 }, tooltip: { trigger: 'axis' },
              xAxis: { type: 'category', data: das.map((o) => o.observedAt.toISOString().slice(0, 10)), axisLabel: { fontSize: 10 } },
              yAxis: { type: 'value', min: 0, max: 7 },
              series: [{ type: 'line', name: 'DAS28', smooth: true, symbolSize: 8, color: '#0d9488', lineStyle: { width: 3 }, data: das.map((o) => o.valueNum),
                markArea: { silent: true, data: [[{ yAxis: 0, itemStyle: { color: 'rgba(5,150,105,0.10)' } }, { yAxis: 2.6 }], [{ yAxis: 2.6, itemStyle: { color: 'rgba(2,132,199,0.07)' } }, { yAxis: 3.2 }], [{ yAxis: 3.2, itemStyle: { color: 'rgba(217,119,6,0.07)' } }, { yAxis: 5.1 }], [{ yAxis: 5.1, itemStyle: { color: 'rgba(220,38,38,0.07)' } }, { yAxis: 7 }]] } }],
            }} />
          </div>
        </section>

        <div className="space-y-6">
          <section className="panel p-5">
            <h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="h-4 w-4 text-primary" />{t(L, 'nextVisit')}</h2>
            {p.appointments[0] ? <p className="mt-2 text-sm"><span className="text-lg font-semibold">{fmtDate(p.appointments[0].startsAt, L)}</span><span className="block text-muted-foreground">{new Intl.DateTimeFormat(L === 'sv' ? 'sv-SE' : 'en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' }).format(p.appointments[0].startsAt)}{p.appointments[0].clinician?.name ? ` · ${p.appointments[0].clinician.name}` : ''}</span></p> : <p className="mt-2 text-sm text-muted-foreground">{t(L, 'noVisit')}</p>}
          </section>
          <section className="panel p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Droplet className="h-4 w-4 text-primary" />{t(L, 'bloodTests')}</h2>
            {lastLab && <p className="mt-2 text-sm">{t(L, 'lastTests', { date: fmtDate(lastLab.observedAt, L) })}</p>}
            {lastLab && Number.isFinite(interval) && <p className="mt-1 text-sm text-muted-foreground">{t(L, 'testsAround', { n: interval, date: fmtDate(new Date(lastLab.observedAt.getTime() + interval * 86_400_000), L) })}</p>}
          </section>
        </div>

        <section className="panel p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Pill className="h-4 w-4 text-primary" />{t(L, 'medicines')}</h2>
          <ul className="mt-3 space-y-2 text-sm">{p.medications.map((m) => <li key={m.id} className="rounded-lg bg-muted/40 p-3"><span className="font-medium">{drugLabel(m.drugName)}</span> {m.dose} {m.doseUnit}, {m.frequency}<span className="block text-xs text-muted-foreground">{t(L, 'since')} {fmtDate(m.startDate, L)}{!m.isFullDose ? ` · ${t(L, 'reduced')}` : ''}</span></li>)}</ul>
        </section>

        <section className="panel p-5 lg:col-span-2">
          <h2 className="font-semibold">{t(L, 'tellUs')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t(L, 'tellUsText')}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Link href="/me/diary" className="group flex items-center gap-3 rounded-xl border border-border p-4 transition-colors hover:border-primary/40"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary"><NotebookPen className="h-5 w-5" /></span><span className="flex-1"><span className="block font-medium">{t(L, 'diary')}</span><span className="text-xs text-muted-foreground">{t(L, 'minutes', { n: 1 })}</span></span><ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-primary" /></Link>
            <Link href="/me/questionnaires" className="group flex items-center gap-3 rounded-xl border border-border p-4 transition-colors hover:border-primary/40"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary"><ClipboardList className="h-5 w-5" /></span><span className="flex-1"><span className="block font-medium">{t(L, 'questionnaires')}</span><span className="text-xs text-muted-foreground">HAQ · RAPID3 · VAS</span></span><ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-primary" /></Link>
          </div>
          {p.questionnaires.length > 0 && (
            <div className="mt-4"><div className="label mb-2">{t(L, 'recent')}</div>
              <ul className="space-y-1 text-sm">{p.questionnaires.map((q) => <li key={q.id} className="flex justify-between gap-2"><span>{L === 'sv' ? QUESTIONNAIRES[q.kind as keyof typeof QUESTIONNAIRES]?.sv : QUESTIONNAIRES[q.kind as keyof typeof QUESTIONNAIRES]?.title}</span><span className="text-muted-foreground">{fmtDate(q.submittedAt, L)}</span></li>)}</ul>
            </div>
          )}
        </section>
      </div>
      <p className="mt-6 flex items-center gap-2 text-xs text-muted-foreground"><Info className="h-3.5 w-3.5" />{t(L, 'urgent')} {t(L, 'synthetic')}</p>
    </>
  );
}
