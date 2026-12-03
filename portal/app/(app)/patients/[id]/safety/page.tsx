import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader } from '@/components/ui';
import { Toast } from '@/components/toast';
import { SubmitButton } from '@/components/submit-button';
import { PATIENT_FORM_ERRORS } from '@/components/clinical/patient-form';
import { recordSafety } from '@/clinical/patient-actions';
import { REPRO, SCREENING, SCREEN_RESULTS, VACCINES } from '@/clinical/safety';
import { ageOn } from '@/clinical/format';

export const metadata = { title: 'Record screening and prevention' };

/** Screening results, vaccinations, reproductive status and teriflunomide levels (rules R9–R12). Every section is optional. */
export default async function SafetyRecordPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams, requireAuth('NURSE')]);
  const p = await prisma.patient.findUnique({ where: { id }, select: { id: true, givenName: true, familyName: true, status: true, sex: true, birthDate: true, medications: { where: { drugName: 'leflunomide' }, select: { id: true }, take: 1 } } });
  if (!p) notFound();
  if (p.status !== 'ACTIVE') redirect(`/patients/${id}?error=closed`);
  const today = new Date().toISOString().slice(0, 10);
  const min = p.birthDate.toISOString().slice(0, 10);
  const date = (name: string, label = 'Date') => <label className="space-y-1 text-sm"><span>{label}</span><input className="input" type="date" name={name} max={today} min={min} defaultValue={today} /></label>;
  return (
    <>
      {sp.error && <Toast variant="error">{PATIENT_FORM_ERRORS[sp.error] ?? 'Check the form.'}</Toast>}
      <PageHeader crumbs={[{ label: 'Patients', href: '/patients' }, { label: p.id, href: `/patients/${p.id}` }, { label: 'Screening and prevention' }]} title={`Screening and prevention · ${p.givenName} ${p.familyName}`} subtitle="Fill in only what you have. Each entry is dated; the rules re-run when you save." icon={ShieldCheck} />
      <form action={recordSafety} className="panel max-w-3xl space-y-6 p-5">
        <input type="hidden" name="patientId" value={p.id} />

        <fieldset className="space-y-3">
          <legend className="label mb-1">Screening before advanced therapy</legend>
          <p className="text-xs text-muted-foreground">TB and hepatitis screening before a biologic or JAK inhibitor (EMA product information). Leave a test empty if it was not done.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {date('screenedOn', 'Sample date')}
            <span className="hidden sm:block" />
            {Object.entries(SCREENING).map(([code, label]) => (
              <label key={code} className="space-y-1 text-sm"><span>{label}</span>
                <select className="input" name={`screen_${code}`} defaultValue=""><option value="">Not recorded</option>{Object.entries(SCREEN_RESULTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="label mb-1">Vaccinations</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {date('vaccinatedOn', 'Given on')}
            <div className="flex flex-col justify-end gap-2 text-sm">
              {Object.entries(VACCINES).map(([code, label]) => <label key={code} className="flex items-center gap-2"><input type="checkbox" name={`vacc_${code}`} />{label}</label>)}
            </div>
          </div>
        </fieldset>

        {p.sex === 'female' && ageOn(p.birthDate) <= 55 && (
          <fieldset className="space-y-3">
            <legend className="label mb-1">Pregnancy</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm"><span>Reproductive status</span>
                <select className="input" name="reproStatus" defaultValue=""><option value="">No change</option>{Object.entries(REPRO).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </label>
              {date('reproOn', 'As of')}
            </div>
          </fieldset>
        )}

        {p.medications.length > 0 && (
          <fieldset className="space-y-3">
            <legend className="label mb-1">Leflunomide elimination</legend>
            <p className="text-xs text-muted-foreground">Teriflunomide (A771726) level. Two levels below 0.02 mg/L, at least 14 days apart, end the exposure (product information).</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm"><span>Level (mg/L)</span><input className="input" name="teriflunomide" inputMode="decimal" placeholder="e.g. 0.01" /></label>
              {date('levelOn', 'Sample date')}
            </div>
          </fieldset>
        )}

        <div className="flex gap-2">
          <SubmitButton className="btn btn-primary" pendingText="Saving…">Save</SubmitButton>
          <Link href={`/patients/${p.id}#safety`} className="btn btn-ghost">Cancel</Link>
        </div>
      </form>
    </>
  );
}
