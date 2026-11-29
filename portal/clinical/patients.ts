/**
 * Patient records entered in the Portal: registration, details, record status, and assessments.
 *
 * Domain rules (docs/TRACEABILITY.md REQ-21):
 *   - A record is never deleted to correct it. A patient who leaves monitoring is closed (INACTIVE,
 *     with a reason); a record registered by mistake is ENTERED_IN_ERROR, and only that state may
 *     be purged, by an admin.
 *   - Data from the source system (the synthetic EHR feed) is read-only here: corrections belong in
 *     the source. Assessments entered in the Portal can be retracted with a reason; they stay in
 *     the record, struck through, and every reader ignores them (status 'final' only).
 *   - DAS28-CRP and CDAI are always computed from their components, never typed in.
 */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { computeCdai, computeDas28Crp } from '@/clinical/scores';
import { loadSyntheticConfig } from '@/clinical/config-loader';
import { fromLocalInput } from '@/lib/datetime';

export const FINAL = 'final';
export const ENTERED_IN_ERROR = 'entered-in-error';
/** Observations from Portal-entered assessments carry this source; everything else came from the source system. */
export const PORTAL_SOURCE = 'portal_entry';

/** Why a record left active monitoring. */
export const CLOSE_REASONS = { transferred: 'Transferred to another clinic', moved: 'Moved out of the region', deceased: 'Deceased', withdrew: 'Withdrew from monitoring', other: 'Other' } as const;
/** Why a record was entered in error. */
export const ERROR_REASONS = { duplicate: 'Duplicate of another record', wrong_person: 'Registered for the wrong person', test: 'Test or practice record' } as const;
export const REASON_LABEL: Record<string, string> = { ...CLOSE_REASONS, ...ERROR_REASONS };

export const COMORBIDITIES = () => Object.keys(loadSyntheticConfig().demographics.comorbidity_prevalence);
export const REGIONS = () => Object.keys(loadSyntheticConfig().regions);

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').transform((s) => new Date(`${s}T00:00:00Z`)).refine((d) => !Number.isNaN(d.getTime()), 'Not a date');
const checkbox = z.preprocess((v) => v === 'on' || v === '1' || v === 'true', z.boolean());

export const PatientDetails = z
  .object({
    givenName: z.string().trim().min(1, 'Given name is required').max(60),
    familyName: z.string().trim().min(1, 'Family name is required').max(60),
    birthDate: date,
    sex: z.enum(['female', 'male']),
    region: z.string().trim().min(1).max(60),
    diagnosisDate: date,
    rfPositive: checkbox,
    acpaPositive: checkbox,
    smoker: checkbox,
    comorbidities: z.array(z.string()).default([]),
    primaryClinicianId: z.string().trim().transform((s) => s || null),
  })
  .refine((p) => p.birthDate.getTime() < Date.now(), { path: ['birthDate'], message: 'Birth date is in the future' })
  .refine((p) => p.diagnosisDate.getTime() >= p.birthDate.getTime() && p.diagnosisDate.getTime() <= Date.now(), { path: ['diagnosisDate'], message: 'Diagnosis must fall between birth and today' });
export type PatientDetailsInput = z.infer<typeof PatientDetails>;

export function parsePatientForm(fd: FormData) {
  return PatientDetails.safeParse({
    givenName: fd.get('givenName') ?? '', familyName: fd.get('familyName') ?? '', birthDate: fd.get('birthDate') ?? '', sex: fd.get('sex') ?? '',
    region: fd.get('region') ?? '', diagnosisDate: fd.get('diagnosisDate') ?? '', rfPositive: fd.get('rfPositive'), acpaPositive: fd.get('acpaPositive'),
    smoker: fd.get('smoker'), comorbidities: fd.getAll('comorbidities').map(String).filter((c) => COMORBIDITIES().includes(c)), primaryClinicianId: fd.get('primaryClinicianId') ?? '',
  });
}

/** The next free record number in the cohort's series (SYN-RA-0001 …), so registered records read like the rest. */
export async function nextPatientId(tx: Prisma.TransactionClient = prisma): Promise<string> {
  const [row] = await tx.$queryRaw<{ n: number | null }[]>`SELECT max(substring(id from 'SYN-RA-(\\d+)$')::int) AS n FROM "Patient" WHERE id ~ '^SYN-RA-\\d+$'`;
  return `SYN-RA-${String((row?.n ?? 0) + 1).padStart(4, '0')}`;
}

// ------------------------------------------------------------------ assessments
const num = (min: number, max: number, int = false) => z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : Number(String(v).replace(',', '.'))), (int ? z.number().int() : z.number()).min(min).max(max).optional());

export const Assessment = z
  .object({
    occurredAt: z.date({ error: 'Date and time' }),
    encounterType: z.enum(['outpatient_rheumatology', 'nurse_followup']),
    tjc28: num(0, 28, true), sjc28: num(0, 28, true), crp: num(0, 300), pga: num(0, 100, true), ega: num(0, 100, true),
    esr: num(0, 150, true), haq: num(0, 3), pain: num(0, 100, true),
    hb: num(40, 220, true), wbc: num(0, 50), plt: num(0, 1500, true), alt: num(0, 20), creatinine: num(10, 1500, true),
    summary: z.string().trim().max(500).optional().transform((s) => s || undefined),
  })
  .refine((a) => a.occurredAt.getTime() <= Date.now() + 5 * 60_000, { path: ['occurredAt'], message: 'An assessment cannot be in the future' })
  .refine((a) => [a.tjc28, a.sjc28, a.crp, a.pga].every((v) => v === undefined) || [a.tjc28, a.sjc28, a.crp, a.pga].every((v) => v !== undefined), { path: ['tjc28'], message: 'DAS28-CRP needs all four: tender and swollen joints, CRP and patient global' })
  .refine((a) => Object.entries(a).some(([k, v]) => !['occurredAt', 'encounterType', 'summary'].includes(k) && v !== undefined), { path: ['tjc28'], message: 'Enter at least one measurement' });
export type AssessmentInput = z.infer<typeof Assessment>;

type Obs = { category: 'disease_activity' | 'pro' | 'safety_lab'; code: string; valueNum: number; unit: string; provenance: string; refLow?: number; refHigh?: number };

/** The observations one assessment produces: the components as entered, and the indices computed from them. */
export function assessmentObservations(a: AssessmentInput, sex: string): Obs[] {
  const out: Obs[] = [];
  const add = (category: Obs['category'], code: string, v: number | undefined, unit: string, ref?: [number, number], provenance = 'structured_record') => {
    if (v !== undefined) out.push({ category, code, valueNum: v, unit, provenance, ...(ref ? { refLow: ref[0], refHigh: ref[1] } : {}) });
  };
  add('disease_activity', 'TJC28', a.tjc28, 'joints');
  add('disease_activity', 'SJC28', a.sjc28, 'joints');
  add('disease_activity', 'PGA', a.pga, 'mm');
  add('disease_activity', 'EGA', a.ega, 'mm');
  add('disease_activity', 'CRP', a.crp, 'mg/L', [0, 5]);
  add('disease_activity', 'ESR', a.esr, 'mm/h', [0, sex === 'female' ? 28 : 20]);
  if (a.tjc28 !== undefined && a.sjc28 !== undefined && a.crp !== undefined && a.pga !== undefined) add('disease_activity', 'DAS28-CRP', computeDas28Crp(a.tjc28, a.sjc28, a.crp, a.pga), 'score', undefined, 'derived');
  if (a.tjc28 !== undefined && a.sjc28 !== undefined && a.pga !== undefined && a.ega !== undefined) add('disease_activity', 'CDAI', computeCdai(a.tjc28, a.sjc28, a.pga, a.ega), 'score', undefined, 'derived');
  add('pro', 'HAQ-DI', a.haq, 'score');
  add('pro', 'PAIN-VAS', a.pain, 'mm');
  // Reference ranges from the same configuration as the source-system labs, so both read alike.
  const rr = (k: string) => { const r = loadSyntheticConfig().labs.reference_ranges[k]; return r ? ([Number(r[0]), Number(r[1])] as [number, number]) : undefined; };
  add('safety_lab', 'HB', a.hb, 'g/L', rr('HB'));
  add('safety_lab', 'CBC', a.wbc, '10^9/L', rr('WBC'));
  add('safety_lab', 'PLT', a.plt, '10^9/L', rr('PLT'));
  add('safety_lab', 'ALT', a.alt, 'µkat/L', rr('ALT'));
  add('safety_lab', 'CREATININE', a.creatinine, 'µmol/L', rr('CREATININE'));
  return out;
}

/** `timeZone`: the person's zone, in which the date-time field is wall-clock time. */
export function parseAssessmentForm(fd: FormData, timeZone: string) {
  const at = fromLocalInput(String(fd.get('occurredAt') ?? ''), timeZone);
  const keys = ['encounterType', 'tjc28', 'sjc28', 'crp', 'pga', 'ega', 'esr', 'haq', 'pain', 'hb', 'wbc', 'plt', 'alt', 'creatinine', 'summary'] as const;
  return Assessment.safeParse({ ...Object.fromEntries(keys.map((k) => [k, fd.get(k) ?? undefined])), occurredAt: at ?? undefined });
}

/** The first validation message, for a form error toast. */
export const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? 'Check the form.';
