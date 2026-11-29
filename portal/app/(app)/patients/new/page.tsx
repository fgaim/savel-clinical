import Link from 'next/link';
import { UserPlus } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader } from '@/components/ui';
import { Toast } from '@/components/toast';
import { SubmitButton } from '@/components/submit-button';
import { PatientFields, PATIENT_FORM_ERRORS } from '@/components/clinical/patient-form';
import { registerPatient } from '@/clinical/patient-actions';

export const metadata = { title: 'Register patient' };

export default async function NewPatient({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [sp] = await Promise.all([searchParams, requireAuth('NURSE')]);
  return (
    <>
      {sp.error && <Toast variant="error">{PATIENT_FORM_ERRORS[sp.error] ?? 'Check the form.'}</Toast>}
      <PageHeader crumbs={[{ label: 'Patients', href: '/patients' }, { label: 'Register' }]} title="Register a patient" subtitle="Adds a record to monitoring. It gets the next record number, and rules start running as soon as there is data. Synthetic people only." icon={UserPlus} />
      <form action={registerPatient} className="panel max-w-3xl p-5">
        <PatientFields />
        <div className="mt-6 flex items-center gap-2 border-t border-border pt-4">
          <SubmitButton className="btn btn-primary" pendingText="Registering…"><UserPlus className="h-4 w-4" />Register</SubmitButton>
          <Link href="/patients" className="btn btn-ghost">Cancel</Link>
          <p className="ml-auto text-xs text-muted-foreground">Next: record a first assessment, and invite them to the patient portal.</p>
        </div>
      </form>
    </>
  );
}
