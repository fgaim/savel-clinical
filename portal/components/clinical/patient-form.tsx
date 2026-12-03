import { prisma } from '@/lib/prisma';
import { COMORBIDITIES, REGIONS } from '@/clinical/patients';

type Values = {
  givenName: string; familyName: string; birthDate: Date; sex: string; region: string; diagnosisDate: Date;
  rfPositive: boolean; acpaPositive: boolean; smoker: boolean; comorbidities: string[]; primaryClinicianId: string | null;
};

const iso = (d?: Date) => d?.toISOString().slice(0, 10) ?? '';
const label = (c: string) => c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());

/** Patient details fields, shared by Register and Edit. Server component: renders inside the caller's <form>. */
export async function PatientFields({ values }: { values?: Values }) {
  const clinicians = await prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['CLINICIAN', 'CLINICAL_LEAD'] } }, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true, title: true } });
  const today = iso(new Date());
  const v = values;
  return (
    <div className="space-y-5">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="label mb-2">Person</legend>
        <label className="space-y-1 text-sm"><span>Given name</span><input className="input" name="givenName" required maxLength={60} defaultValue={v?.givenName} autoComplete="off" /></label>
        <label className="space-y-1 text-sm"><span>Family name</span><input className="input" name="familyName" required maxLength={60} defaultValue={v?.familyName} autoComplete="off" /></label>
        <label className="space-y-1 text-sm"><span>Birth date</span><input className="input" type="date" name="birthDate" required max={today} min="1900-01-01" defaultValue={iso(v?.birthDate)} /></label>
        <label className="space-y-1 text-sm"><span>Sex</span>
          <select className="input" name="sex" required defaultValue={v?.sex ?? ''}><option value="" disabled>Choose…</option><option value="female">Female</option><option value="male">Male</option></select>
        </label>
        <label className="space-y-1 text-sm sm:col-span-2"><span>Region</span>
          <select className="input" name="region" required defaultValue={v?.region ?? ''}><option value="" disabled>Choose…</option>{REGIONS().map((r) => <option key={r} value={r}>{r}</option>)}</select>
        </label>
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="label mb-2">Rheumatoid arthritis</legend>
        <label className="space-y-1 text-sm"><span>Diagnosed</span><input className="input" type="date" name="diagnosisDate" required max={today} min="1900-01-01" defaultValue={iso(v?.diagnosisDate)} /></label>
        <label className="space-y-1 text-sm"><span>Primary rheumatologist</span>
          <select className="input" name="primaryClinicianId" defaultValue={v?.primaryClinicianId ?? ''}><option value="">Not assigned</option>{clinicians.map((c) => <option key={c.id} value={c.id}>{c.name ?? c.email}{c.title ? `, ${c.title}` : ''}</option>)}</select>
        </label>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm sm:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" name="rfPositive" defaultChecked={v?.rfPositive ?? false} />RF positive</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="acpaPositive" defaultChecked={v?.acpaPositive ?? false} />ACPA positive</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="smoker" defaultChecked={v?.smoker ?? false} />Current smoker</label>
        </div>
      </fieldset>

      <fieldset>
        <legend className="label mb-2">Comorbidities</legend>
        <div className="grid gap-2 text-sm sm:grid-cols-2">
          {COMORBIDITIES().map((c) => <label key={c} className="flex items-center gap-2"><input type="checkbox" name="comorbidities" value={c} defaultChecked={v?.comorbidities.includes(c)} />{label(c)}</label>)}
        </div>
      </fieldset>
    </div>
  );
}

/** Messages for the error codes the patient actions redirect with (clinical/patient-actions.ts). */
export const PATIENT_FORM_ERRORS: Record<string, string> = {
  givenName: 'Enter the given name.', familyName: 'Enter the family name.', birthDate: 'Check the birth date: it cannot be in the future.',
  sex: 'Choose the sex.', region: 'Choose a region.', diagnosisDate: 'Check the diagnosis date: between birth and today.',
  primaryClinicianId: 'The primary rheumatologist must be an active rheumatologist or clinical lead.', busy: 'Someone registered a patient at the same moment. Try again.',
  enteredInError: 'This record is marked entered in error and can no longer be edited.', closed: 'This record is closed. Reopen it first.',
  statusReason: 'Choose a reason.', statusNote: 'Add a note when the reason is "Other".', notEnteredInError: 'Only a record marked entered in error can be deleted.',
  confirm: 'Type the record number exactly to confirm.', email: 'Enter a valid email address.', hasAccount: 'This patient already has a portal account.',
  emailTaken: 'That email address already belongs to an account.', occurredAt: 'Check the date and time: an assessment cannot be in the future.',
  tjc28: 'DAS28-CRP needs all four: tender joints, swollen joints, CRP and patient global. Enter at least one measurement.',
  notRetractable: 'Only an entry made in the Portal can be retracted here. Correct source-system data at the source.',
  notYours: 'You can retract your own entries. A rheumatologist can retract any.', reason: 'Give a reason for the retraction.', form: 'Check the form.',
  safetyDate: 'Give the date for each section you filled in: not in the future, not before birth.', safetyEmpty: 'Fill in at least one result, vaccination, status or level.',
  safetyLevel: 'Enter the teriflunomide level in mg/L, e.g. 0.01.',
};
