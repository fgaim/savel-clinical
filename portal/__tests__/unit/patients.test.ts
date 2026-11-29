import { describe, expect, it } from 'vitest';
import { Assessment, PatientDetails, assessmentObservations, parseAssessmentForm } from '@/clinical/patients';
import { computeDas28Crp } from '@/clinical/scores';
import { fromLocalInput, toLocalInput } from '@/lib/datetime';

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

describe('Portal-entered assessments', () => {
  it('computes DAS28-CRP and CDAI from the components; they are never typed', () => {
    const a = Assessment.parse({ occurredAt: new Date('2026-11-20T09:30:00Z'), encounterType: 'outpatient_rheumatology', tjc28: '6', sjc28: '4', crp: '12,5', pga: '55', ega: '40' });
    const obs = assessmentObservations(a, 'female');
    const das = obs.find((o) => o.code === 'DAS28-CRP')!;
    expect(das.valueNum).toBe(computeDas28Crp(6, 4, 12.5, 55));
    expect(das.provenance).toBe('derived');
    expect(obs.find((o) => o.code === 'CDAI')!.valueNum).toBe(19.5);
    expect(obs.find((o) => o.code === 'CRP')).toMatchObject({ valueNum: 12.5, refLow: 0, refHigh: 5 });
  });

  it('refuses a partial DAS28-CRP, an empty assessment, and a future one', () => {
    const base = { occurredAt: new Date('2026-11-20T09:30:00Z'), encounterType: 'nurse_followup' };
    expect(Assessment.safeParse({ ...base, tjc28: '6', sjc28: '4' }).success).toBe(false);
    expect(Assessment.safeParse(base).success).toBe(false);
    expect(Assessment.safeParse({ ...base, hb: '128' }).success).toBe(true);
    expect(Assessment.safeParse({ ...base, occurredAt: new Date(Date.now() + 86_400_000), hb: '128' }).success).toBe(false);
    expect(Assessment.safeParse({ ...base, tjc28: '29', sjc28: '4', crp: '3', pga: '20' }).success).toBe(false);
  });

  it('reads the date-time field as wall-clock time in the person’s zone', () => {
    const r = parseAssessmentForm(fd({ occurredAt: '2026-07-01T09:30', encounterType: 'nurse_followup', hb: '130' }), 'Europe/Stockholm');
    expect(r.success && r.data.occurredAt.toISOString()).toBe('2026-07-01T07:30:00.000Z');
    expect(fromLocalInput('2026-01-15T09:30', 'Europe/Stockholm')!.toISOString()).toBe('2026-01-15T08:30:00.000Z');
    expect(toLocalInput(new Date('2026-07-01T07:30:00Z'), 'Europe/Stockholm')).toBe('2026-07-01T09:30');
    expect(fromLocalInput('not a date', 'UTC')).toBeNull();
  });
});

describe('Patient details', () => {
  const ok = { givenName: 'Ada', familyName: 'Berg', birthDate: '1970-05-10', sex: 'female', region: 'Uppsala', diagnosisDate: '2019-03-01', rfPositive: 'on', acpaPositive: null, smoker: null, comorbidities: [], primaryClinicianId: '' };
  it('accepts a valid record and reads checkboxes', () => {
    const r = PatientDetails.parse(ok);
    expect(r.rfPositive).toBe(true);
    expect(r.acpaPositive).toBe(false);
    expect(r.primaryClinicianId).toBeNull();
  });
  it('refuses a diagnosis before birth or in the future, and a missing name', () => {
    expect(PatientDetails.safeParse({ ...ok, diagnosisDate: '1960-01-01' }).success).toBe(false);
    expect(PatientDetails.safeParse({ ...ok, diagnosisDate: '2999-01-01' }).success).toBe(false);
    expect(PatientDetails.safeParse({ ...ok, givenName: '  ' }).success).toBe(false);
  });
});
