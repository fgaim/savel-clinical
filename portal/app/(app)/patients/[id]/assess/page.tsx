import { notFound, redirect } from 'next/navigation';
import { ClipboardPlus } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, currentDatePrefs } from '@/lib/require-auth';
import { toLocalInput } from '@/lib/datetime';
import { PageHeader } from '@/components/ui';
import { Toast } from '@/components/toast';
import { AssessmentForm } from '@/components/clinical/assessment-form';
import { PATIENT_FORM_ERRORS } from '@/components/clinical/patient-form';
import { recordAssessment } from '@/clinical/patient-actions';

export const metadata = { title: 'Record assessment' };

export default async function AssessPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const [{ id }, sp, , prefs] = await Promise.all([params, searchParams, requireAuth('NURSE'), currentDatePrefs()]);
  const p = await prisma.patient.findUnique({ where: { id }, select: { id: true, givenName: true, familyName: true, status: true } });
  if (!p) notFound();
  if (p.status !== 'ACTIVE') redirect(`/patients/${id}?error=closed`);
  return (
    <>
      {sp.error && <Toast variant="error">{PATIENT_FORM_ERRORS[sp.error] ?? 'Check the values: one is outside its range.'}</Toast>}
      <PageHeader crumbs={[{ label: 'Patients', href: '/patients' }, { label: p.id, href: `/patients/${p.id}` }, { label: 'Record assessment' }]} title={`Record assessment · ${p.givenName} ${p.familyName}`} subtitle="Enter what was measured; leave the rest empty. Times are in your time zone." icon={ClipboardPlus} />
      <AssessmentForm action={recordAssessment} patientId={p.id} now={toLocalInput(new Date(), prefs.timeZone)} cancelHref={`/patients/${p.id}`} />
    </>
  );
}
