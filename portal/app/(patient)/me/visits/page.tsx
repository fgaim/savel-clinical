import { CalendarDays, Droplet } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { t, fmtDate, type Locale } from '@/clinical/portal/i18n';
import { LAB_LABEL } from '@/clinical/format';

export const metadata = { title: 'Visits and labs' };

const KIND: Record<string, { en: string; sv: string }> = { outpatient_rheumatology: { en: 'Rheumatologist', sv: 'Reumatolog' }, nurse_followup: { en: 'Specialist nurse', sv: 'Sjuksköterska' }, telephone: { en: 'Telephone', sv: 'Telefon' }, rheumatologist: { en: 'Rheumatologist', sv: 'Reumatolog' }, nurse: { en: 'Specialist nurse', sv: 'Sjuksköterska' }, lab: { en: 'Blood tests', sv: 'Blodprov' } };

export default async function Visits() {
  const user = await requireAuth('PATIENT');
  const L = (user.locale === 'sv' ? 'sv' : 'en') as Locale;
  if (!user.patientId) return null;
  const [past, upcoming, labs] = await Promise.all([
    prisma.encounter.findMany({ where: { patientId: user.patientId, status: 'final' }, orderBy: { occurredAt: 'desc' }, take: 20 }),
    prisma.appointment.findMany({ where: { patientId: user.patientId, startsAt: { gte: new Date() } }, orderBy: { startsAt: 'asc' } }),
    prisma.observation.findMany({ where: { status: 'final', patientId: user.patientId, category: 'safety_lab' }, orderBy: { observedAt: 'desc' }, take: 25 }),
  ]);
  return (
    <>
      <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><CalendarDays className="h-6 w-6 text-primary" />{t(L, 'visits')}</h1>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="panel p-5">
          <h2 className="font-semibold">{t(L, 'upcoming')}</h2>
          <ul className="mt-3 space-y-2 text-sm">{upcoming.length ? upcoming.map((a) => <li key={a.id} className="rounded-lg bg-primary/5 p-3"><span className="font-medium">{fmtDate(a.startsAt, L)}</span> · {KIND[a.kind]?.[L] ?? a.kind}</li>) : <li className="text-muted-foreground">{t(L, 'noVisit')}</li>}</ul>
          <h2 className="mt-6 font-semibold">{t(L, 'pastVisits')}</h2>
          <ul className="mt-3 divide-y divide-border text-sm">{past.map((e) => <li key={e.id} className="flex justify-between gap-2 py-2"><span>{fmtDate(e.occurredAt, L)}</span><span className="text-muted-foreground">{KIND[e.encounterType]?.[L] ?? e.encounterType} · {e.clinicianName}</span></li>)}</ul>
        </section>
        <section className="panel p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Droplet className="h-4 w-4 text-primary" />{t(L, 'bloodTests')}</h2>
          <table className="mt-3 w-full text-sm"><tbody>{labs.map((l) => <tr key={l.id} className="border-b border-border/60 last:border-0"><td className="py-1.5 text-muted-foreground">{fmtDate(l.observedAt, L)}</td><td className="py-1.5">{LAB_LABEL[l.code] ?? l.code}</td><td className="py-1.5 text-right tabular-nums">{l.valueNum} <span className="text-xs text-muted-foreground">{l.unit}</span></td></tr>)}</tbody></table>
        </section>
      </div>
    </>
  );
}
