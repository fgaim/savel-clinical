/**
 * Golden cases for the safety rules R9–R12 (hand-built patients that must and must not trigger).
 * Runs in CI with zero external dependencies, against the repository rule set.
 */
import { describe, expect, it } from 'vitest';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import type { PatientTimelineSnapshot, TimelineMedication, TimelineObservation } from '@/clinical/types';

const REF = new Date('2026-12-03T00:00:00Z');
const daysAgo = (d: number) => new Date(REF.getTime() - d * 86_400_000).toISOString();

const med = (id: string, drugName: string, drugClass: TimelineMedication['drugClass'], startDays: number, extra: Partial<TimelineMedication> = {}): TimelineMedication => ({
  id, drugName, drugClass, dose: 1, doseUnit: 'mg', frequency: 'weekly', route: 'sc', startDate: daysAgo(startDays), status: 'active', isFullDose: true, source: 'test', ...extra,
});
const ob = (id: string, code: string, days: number, category: TimelineObservation['category'], valueText: string | null, valueNum: number | null = null): TimelineObservation => ({
  id, code, observedAt: daysAgo(days), category, valueText, valueNum, source: 'test', provenance: 'structured_record',
});
const screened = (days: number) => ['IGRA', 'HBSAG', 'ANTI-HBC', 'ANTI-HCV'].map((c) => ob(`s-${c}`, c, days, 'screening', 'negative'));
const vaccinated = (days: number) => [ob('v-pn', 'VACC-PNEUMO', days, 'immunization', 'given'), ob('v-hz', 'VACC-ZOSTER', days, 'immunization', 'given')];

function patient(overrides: Partial<PatientTimelineSnapshot> = {}): PatientTimelineSnapshot {
  return {
    id: 'G', syntheticId: 'G', givenName: 'Golden', familyName: 'Patient', birthDate: '1980-03-01', sex: 'female', region: 'Stockholm', diagnosisDate: '2020-01-15',
    rfPositive: true, acpaPositive: true, smoker: false, comorbidities: [], archetype: 'typical', encounters: [], observations: [], medications: [], notes: [], ...overrides,
  };
}
const flag = (p: PatientTimelineSnapshot, rule: string) => evaluatePatientRules(p, REF).find((f) => f.ruleId === rule);

describe('R9 pre-treatment screening', () => {
  it('flags a biologic started without TB and hepatitis screening, citing the drug’s product information', () => {
    const f = flag(patient({ medications: [med('m1', 'adalimumab', 'bDMARD', 60)] }), 'R9');
    expect(f?.severity).toBe('RED');
    expect(f?.citationKey).toBe('EMA-ADALIMUMAB');
    expect(f?.computedValues.missing).toBe('IGRA, HBSAG, ANTI-HBC, ANTI-HCV');
    expect(f?.promptForReview).toContain('Consider completing or documenting screening');
    expect(f?.onsetAt).toBe(daysAgo(46)); // 14 days after the start
  });

  it('names only what is missing, and is quiet once screening is documented (even late)', () => {
    const partial = flag(patient({ medications: [med('m1', 'tofacitinib', 'tsDMARD', 60)], observations: screened(90).filter((o) => o.code !== 'IGRA') }), 'R9');
    expect(partial?.computedValues.missing).toBe('IGRA');
    expect(flag(patient({ medications: [med('m1', 'tofacitinib', 'tsDMARD', 60)], observations: screened(90) }), 'R9')).toBeUndefined();
    expect(flag(patient({ medications: [med('m1', 'tofacitinib', 'tsDMARD', 60)], observations: screened(5) }), 'R9')).toBeUndefined();
  });

  it('does not count screening older than 6 months before the start, nor courses outside its window', () => {
    expect(flag(patient({ medications: [med('m1', 'etanercept', 'bDMARD', 60)], observations: screened(300) }), 'R9')).toBeDefined();
    expect(flag(patient({ medications: [med('m1', 'etanercept', 'bDMARD', 7)] }), 'R9')).toBeUndefined(); // within the 14-day grace
    expect(flag(patient({ medications: [med('m1', 'etanercept', 'bDMARD', 500)] }), 'R9')).toBeUndefined(); // started over a year ago
    expect(flag(patient({ medications: [med('m1', 'methotrexate', 'csDMARD', 60)] }), 'R9')).toBeUndefined(); // csDMARD
  });

  it('uses the course start, not the latest dose change, and per-drug test lists (rituximab: hepatitis only)', () => {
    const tapered = [med('m1', 'adalimumab', 'bDMARD', 400, { endDate: daysAgo(30), status: 'active' }), med('m2', 'adalimumab', 'bDMARD', 30, { status: 'tapered', isFullDose: false })];
    expect(flag(patient({ medications: tapered }), 'R9')).toBeUndefined();
    const ritux = flag(patient({ medications: [med('m1', 'rituximab', 'bDMARD', 60)], observations: screened(70).filter((o) => o.code !== 'IGRA' && o.code !== 'HBSAG') }), 'R9');
    expect(ritux?.computedValues.missing).toBe('HBSAG');
  });
});

describe('R10 drug contraindicated in pregnancy', () => {
  const planning = (days = 10) => ob('r1', 'REPRO-STATUS', days, 'reproductive', 'planning_pregnancy');

  it('flags methotrexate with documented pregnancy plans', () => {
    const f = flag(patient({ medications: [med('m1', 'methotrexate', 'csDMARD', 400)], observations: [planning()] }), 'R10');
    expect(f?.severity).toBe('RED');
    expect(f?.citationKey).toBe('EMA-METHOTREXATE');
    expect(f?.triggeringEventIds).toEqual(['m1', 'r1']);
    expect(f?.promptForReview).toMatch(/^Consider review of methotrexate with documented planning pregnancy: .*currently taking; product information washout 6 months/);
  });

  it('keeps flagging within the washout after stopping, and not after it', () => {
    const stopped = (days: number) => [med('m1', 'methotrexate', 'csDMARD', 600, { endDate: daysAgo(days), status: 'stopped' })];
    expect(flag(patient({ medications: stopped(60), observations: [planning()] }), 'R10')?.computedValues.daysSinceStopped).toBe(60);
    expect(flag(patient({ medications: stopped(200), observations: [planning()] }), 'R10')).toBeUndefined();
    expect(flag(patient({ medications: [med('m1', 'baricitinib', 'tsDMARD', 300, { endDate: daysAgo(10), status: 'stopped' })], observations: [planning()] }), 'R10')).toBeUndefined(); // 1-week washout
  });

  it('leflunomide: two low teriflunomide levels after stopping end the exposure; one does not', () => {
    const lef = [med('m1', 'leflunomide', 'csDMARD', 700, { endDate: daysAgo(60), status: 'stopped' })];
    const levels = [ob('l1', 'TERIFLUNOMIDE', 40, 'drug_level', null, 0.01), ob('l2', 'TERIFLUNOMIDE', 20, 'drug_level', null, 0.01)];
    expect(flag(patient({ medications: lef, observations: [planning(), levels[0]!] }), 'R10')).toBeDefined();
    expect(flag(patient({ medications: lef, observations: [planning(), ...levels] }), 'R10')).toBeUndefined();
  });

  it('is quiet without pregnancy plans, once plans end, and for compatible drugs', () => {
    expect(flag(patient({ medications: [med('m1', 'methotrexate', 'csDMARD', 400)] }), 'R10')).toBeUndefined();
    expect(flag(patient({ medications: [med('m1', 'methotrexate', 'csDMARD', 400)], observations: [planning(90), ob('r2', 'REPRO-STATUS', 5, 'reproductive', 'not_planning')] }), 'R10')).toBeUndefined();
    expect(flag(patient({ medications: [med('m1', 'certolizumab', 'bDMARD', 400)], observations: [planning()] }), 'R10')).toBeUndefined();
  });
});

describe('R11 vaccinations on advanced therapy', () => {
  it('flags missing pneumococcal vaccination on a biologic, and adds zoster on a JAK inhibitor', () => {
    const bio = flag(patient({ medications: [med('m1', 'abatacept', 'bDMARD', 90)], observations: screened(100) }), 'R11');
    expect(bio?.computedValues.missing).toBe('VACC-PNEUMO');
    expect(bio?.severity).toBe('AMBER');
    const jak = flag(patient({ medications: [med('m1', 'upadacitinib', 'tsDMARD', 90)] }), 'R11');
    expect(jak?.computedValues.missing).toBe('VACC-PNEUMO, VACC-ZOSTER');
    expect(jak?.promptForReview).toBe('Consider vaccination review on upadacitinib: no documented pneumococcal vaccination or recombinant zoster vaccination.');
  });

  it('asks for zoster on a biologic from age 65, and is quiet when vaccinated or in the first 30 days', () => {
    const older = flag(patient({ birthDate: '1955-01-01', medications: [med('m1', 'etanercept', 'bDMARD', 90)], observations: [ob('v-pn', 'VACC-PNEUMO', 80, 'immunization', 'given')] }), 'R11');
    expect(older?.computedValues.missing).toBe('VACC-ZOSTER');
    expect(flag(patient({ medications: [med('m1', 'tofacitinib', 'tsDMARD', 90)], observations: vaccinated(80) }), 'R11')).toBeUndefined();
    expect(flag(patient({ medications: [med('m1', 'tofacitinib', 'tsDMARD', 20)] }), 'R11')).toBeUndefined();
    expect(flag(patient({ medications: [med('m1', 'methotrexate', 'csDMARD', 300)] }), 'R11')).toBeUndefined();
  });
});

describe('R12 JAK inhibitor risk factors', () => {
  it('flags a JAK inhibitor with an EMA 2023 risk factor, citing the referral', () => {
    const f = flag(patient({ smoker: true, comorbidities: ['cardiovascular_disease', 'hypertension'], medications: [med('m1', 'baricitinib', 'tsDMARD', 200)] }), 'R12');
    expect(f?.citationKey).toBe('EMA-JAKI');
    expect(f?.computedValues.factors).toBe('smoker, cardiovascular disease');
    expect(f?.promptForReview).toContain('EMA advises use only if no suitable treatment alternatives are available');
  });

  it('dates an age-only flag from the 65th birthday, and is quiet without risk factors or a JAK inhibitor', () => {
    const f = flag(patient({ birthDate: '1961-09-03', medications: [med('m1', 'tofacitinib', 'tsDMARD', 800)] }), 'R12');
    expect(f?.computedValues.factors).toBe('age 65');
    expect(f?.onsetAt).toBe('2026-09-03T00:00:00.000Z');
    expect(flag(patient({ medications: [med('m1', 'tofacitinib', 'tsDMARD', 200)] }), 'R12')).toBeUndefined();
    expect(flag(patient({ smoker: true, medications: [med('m1', 'adalimumab', 'bDMARD', 200)] }), 'R12')).toBeUndefined();
  });
});
