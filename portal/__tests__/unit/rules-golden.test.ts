/**
 * Golden Test Cases for Rules R1–R8 (Section 5: hand-built patients that must and must not trigger).
 * Runs in CI with zero external dependencies.
 */
import { describe, expect, it } from 'vitest';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import type { PatientTimelineSnapshot } from '@/clinical/types';

const REF = new Date('2026-11-28T00:00:00Z');
const daysAgo = (d: number) => new Date(REF.getTime() - d * 86_400_000).toISOString();

function basePatient(overrides: Partial<PatientTimelineSnapshot> = {}): PatientTimelineSnapshot {
  return {
    id: 'GOLDEN-1',
    syntheticId: 'SYN-GOLDEN-1',
    givenName: 'Golden',
    familyName: 'Patient',
    birthDate: '1970-05-10',
    sex: 'female',
    region: 'Stockholm',
    diagnosisDate: '2020-01-15',
    rfPositive: true,
    acpaPositive: true,
    comorbidities: [],
    archetype: 'typical',
    encounters: [],
    observations: [
      { id: 'obs-cbc', observedAt: daysAgo(20), category: 'safety_lab', code: 'CBC', valueNum: 6.1, unit: '10^9/L', source: 'test', provenance: 'structured' },
      { id: 'obs-alt', observedAt: daysAgo(20), category: 'safety_lab', code: 'ALT', valueNum: 0.45, unit: 'µkat/L', source: 'test', provenance: 'structured' },
      { id: 'obs-cr', observedAt: daysAgo(20), category: 'safety_lab', code: 'CREATININE', valueNum: 70, unit: 'µmol/L', source: 'test', provenance: 'structured' },
    ],
    medications: [],
    notes: [],
    ...overrides,
  };
}

describe('Golden Rule Tests (R1–R8)', () => {
  it('R1: classifies remission, low, moderate, and high DAS28-CRP accurately', () => {
    const pRem = basePatient({
      observations: [{ id: 'd1', observedAt: daysAgo(10), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 2.1, unit: 'score', source: 'test', provenance: 'structured' }],
    });
    const fRem = evaluatePatientRules(pRem, REF).find((f) => f.ruleId === 'R1');
    expect(fRem?.computedValues.category).toBe('remission');
    expect(fRem?.triggeringEventIds).toEqual(['d1']);

    const pHigh = basePatient({
      observations: [{ id: 'd2', observedAt: daysAgo(10), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 5.5, unit: 'score', source: 'test', provenance: 'structured' }],
    });
    expect(evaluatePatientRules(pHigh, REF).find((f) => f.ruleId === 'R1')?.computedValues.category).toBe('high');
  });

  it('R2: MUST trigger when no improvement ~3 months after starting DMARD; MUST NOT trigger if improved >= 0.6', () => {
    const mustTrigger = basePatient({
      medications: [{ id: 'm1', drugName: 'methotrexate', drugClass: 'csDMARD', dose: 15, doseUnit: 'mg/wk', frequency: 'weekly', route: 'oral', startDate: daysAgo(100), status: 'active', isFullDose: true, source: 'test' }],
      observations: [
        ...basePatient().observations,
        { id: 'd0', observedAt: daysAgo(105), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 4.5, unit: 'score', source: 'test', provenance: 'structured' },
        { id: 'd1', observedAt: daysAgo(5), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 4.3, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(mustTrigger, REF).some((f) => f.ruleId === 'R2')).toBe(true);

    const mustNot = basePatient({
      medications: mustTrigger.medications,
      observations: [
        ...basePatient().observations,
        { id: 'd0', observedAt: daysAgo(105), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 4.8, unit: 'score', source: 'test', provenance: 'structured' },
        { id: 'd1', observedAt: daysAgo(5), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 3.5, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(mustNot, REF).some((f) => f.ruleId === 'R2')).toBe(false);
  });

  it('R3: MUST trigger when target not reached >= 6 months; MUST NOT trigger when in low activity (<= 3.2)', () => {
    const mustTrigger = basePatient({
      medications: [{ id: 'm1', drugName: 'methotrexate', drugClass: 'csDMARD', dose: 20, doseUnit: 'mg/wk', frequency: 'weekly', route: 'oral', startDate: daysAgo(210), status: 'active', isFullDose: true, source: 'test' }],
      observations: [
        ...basePatient().observations,
        { id: 'd1', observedAt: daysAgo(10), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 3.9, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    const r3 = evaluatePatientRules(mustTrigger, REF).find((f) => f.ruleId === 'R3');
    expect(r3?.severity).toBe('RED');
    expect(r3?.triggeringEventIds).toContain('m1');

    const mustNot = basePatient({
      medications: mustTrigger.medications,
      observations: [
        ...basePatient().observations,
        { id: 'd1', observedAt: daysAgo(10), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 2.9, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(mustNot, REF).some((f) => f.ruleId === 'R3')).toBe(false);
  });

  it('R4: MUST trigger on >= 6m sustained remission on full-dose bDMARD without review; MUST NOT trigger if already reviewed', () => {
    const mustTrigger = basePatient({
      medications: [{ id: 'm-bio', drugName: 'adalimumab', drugClass: 'bDMARD', dose: 40, doseUnit: 'mg/2wk', frequency: 'biweekly', route: 'sc', startDate: daysAgo(400), status: 'active', isFullDose: true, taperingReviewAt: null, source: 'test' }],
      observations: [
        ...basePatient().observations,
        { id: 'd1', observedAt: daysAgo(240), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 2.0, unit: 'score', source: 'test', provenance: 'structured' },
        { id: 'd2', observedAt: daysAgo(20), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 1.9, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(mustTrigger, REF).some((f) => f.ruleId === 'R4')).toBe(true);

    const reviewed = basePatient({
      medications: [{ ...mustTrigger.medications[0]!, taperingReviewAt: daysAgo(60) }],
      observations: mustTrigger.observations,
    });
    expect(evaluatePatientRules(reviewed, REF).some((f) => f.ruleId === 'R4')).toBe(false);
  });

  it('R2 v1.1: active disease at the change and no follow-up assessment by 90 days prompts a response assessment', () => {
    const med = (ago: number): PatientTimelineSnapshot['medications'] => [{ id: 'm1', drugName: 'adalimumab', drugClass: 'bDMARD', dose: 40, doseUnit: 'mg', frequency: 'every 2 weeks', route: 'sc', startDate: daysAgo(ago), status: 'active' as const, isFullDose: true, source: 'test' }];
    const das = (id: string, ago: number, v: number) => ({ id, observedAt: daysAgo(ago), category: 'disease_activity' as const, code: 'DAS28-CRP', valueNum: v, unit: 'score', source: 'test', provenance: 'structured' });
    const r2 = (startAgo: number, observations: PatientTimelineSnapshot['observations']) => evaluatePatientRules(basePatient({ medications: med(startAgo), observations: [...basePatient().observations, ...observations] }), REF).find((f) => f.ruleId === 'R2');

    const unassessed = r2(100, [das('b', 100, 4.6)]);
    expect(unassessed?.computedValues.basis).toBe('not_assessed');
    expect(unassessed?.title).toMatch(/not yet assessed/);
    expect(unassessed?.promptForReview).toMatch(/^Consider response assessment/);
    expect(unassessed?.triggeringEventIds).toEqual(['m1', 'b']);
    // Not yet 90 days; or in low activity at the change: nothing to prompt.
    expect(r2(80, [das('b', 80, 4.6)])).toBeUndefined();
    expect(r2(100, [das('b', 100, 3.0)])).toBeUndefined();
    // A second reading inside the change window is not a follow-up: still "not assessed", never "measured".
    expect(r2(100, [das('b0', 110, 4.6), das('b1', 80, 4.5)])?.computedValues.basis).toBe('not_assessed');
    // A real follow-up that improved by >= 0.6 clears it; one that did not is the measured basis.
    expect(r2(100, [das('b', 100, 4.6), das('f', 5, 3.8)])).toBeUndefined();
    expect(r2(100, [das('b', 100, 4.6), das('f', 5, 4.3)])?.computedValues.basis).toBe('measured');
  });

  it('R3 v1.1: judges the latest visit on DAS28-CRP and CDAI together; a borderline visit needs a previous visit above target', () => {
    const mtx: PatientTimelineSnapshot['medications'] = [{ id: 'm1', drugName: 'methotrexate', drugClass: 'csDMARD', dose: 20, doseUnit: 'mg/wk', frequency: 'weekly', route: 'oral', startDate: daysAgo(210), status: 'active' as const, isFullDose: true, source: 'test' }];
    const visit = (id: string, ago: number, das: number, cdai?: number) => [
      { id: `${id}-das`, encounterId: id, observedAt: daysAgo(ago), category: 'disease_activity' as const, code: 'DAS28-CRP', valueNum: das, unit: 'score', source: 'test', provenance: 'structured' },
      ...(cdai === undefined ? [] : [{ id: `${id}-cdai`, encounterId: id, observedAt: daysAgo(ago), category: 'disease_activity' as const, code: 'CDAI', valueNum: cdai, unit: 'score', source: 'test', provenance: 'structured' }]),
    ];
    const r3 = (observations: PatientTimelineSnapshot['observations']) => evaluatePatientRules(basePatient({ medications: mtx, observations: [...basePatient().observations, ...observations] }), REF).find((f) => f.ruleId === 'R3');

    // DAS28 just over the cut-off but CDAI clearly in low activity: not above target on both.
    expect(r3(visit('v2', 10, 3.3, 6))).toBeUndefined();
    // DAS28 just under, CDAI clearly moderate: above target combined; the CDAI is cited.
    const combined = r3(visit('v2', 10, 3.0, 14));
    expect(combined?.computedValues.basis).toBe('combined');
    expect(combined?.triggeringEventIds).toContain('v2-cdai');
    // Borderline (DAS28 3.1, CDAI 10): flagged only when the previous visit was above target, which is cited.
    expect(r3(visit('v2', 10, 3.1, 10))).toBeUndefined();
    const confirmed = r3([...visit('v1', 120, 3.6, 15), ...visit('v2', 10, 3.1, 10)]);
    expect(confirmed?.computedValues.basis).toBe('confirmed_by_previous');
    expect(confirmed?.triggeringEventIds).toContain('v1-das');
  });

  it('R4 v1.1: one transient low-activity reading inside a remission run does not reset it; the latest must be in remission', () => {
    const bio: PatientTimelineSnapshot['medications'] = [{ id: 'm-bio', drugName: 'adalimumab', drugClass: 'bDMARD', dose: 40, doseUnit: 'mg/2wk', frequency: 'biweekly', route: 'sc', startDate: daysAgo(500), status: 'active' as const, isFullDose: true, taperingReviewAt: null, source: 'test' }];
    const das = (vals: [number, number][]) => vals.map(([ago, v], i) => ({ id: `d${i}`, observedAt: daysAgo(ago), category: 'disease_activity' as const, code: 'DAS28-CRP', valueNum: v, unit: 'score', source: 'test', provenance: 'structured' }));
    const r4 = (vals: [number, number][]) => evaluatePatientRules(basePatient({ medications: bio, observations: [...basePatient().observations, ...das(vals)] }), REF).find((f) => f.ruleId === 'R4');

    const blip = r4([[250, 2.0], [130, 2.9], [20, 2.1]]);
    expect(blip?.computedValues.transientReadings).toBe(1);
    expect(r4([[250, 2.0], [130, 2.1], [20, 2.9]])).toBeUndefined();
    // Two transient readings, or one above low activity, break the run.
    expect(r4([[250, 2.0], [180, 2.9], [130, 2.8], [20, 2.1]])).toBeUndefined();
    expect(r4([[250, 2.0], [130, 3.4], [20, 2.1]])).toBeUndefined();
  });

  it('R5: MUST trigger on prednisolone > 90 days; MUST NOT trigger at 45 days', () => {
    const longGc = basePatient({
      medications: [{ id: 'gc1', drugName: 'prednisolone', drugClass: 'glucocorticoid', dose: 5, doseUnit: 'mg/day', frequency: 'daily', route: 'oral', startDate: daysAgo(120), status: 'active', isFullDose: true, source: 'test' }],
    });
    expect(evaluatePatientRules(longGc, REF).some((f) => f.ruleId === 'R5')).toBe(true);

    const shortGc = basePatient({
      medications: [{ ...longGc.medications[0]!, startDate: daysAgo(45) }],
    });
    expect(evaluatePatientRules(shortGc, REF).some((f) => f.ruleId === 'R5')).toBe(false);
  });

  it('R6: MUST trigger when MTX safety labs > 90 days old; MUST NOT trigger when recent', () => {
    const overdue = basePatient({
      medications: [{ id: 'm1', drugName: 'methotrexate', drugClass: 'csDMARD', dose: 15, doseUnit: 'mg/wk', frequency: 'weekly', route: 'oral', startDate: daysAgo(300), status: 'active', isFullDose: true, source: 'test' }],
      observations: [
        { id: 'd1', observedAt: daysAgo(15), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 2.2, unit: 'score', source: 'test', provenance: 'structured' },
        { id: 'l1', observedAt: daysAgo(140), category: 'safety_lab', code: 'CBC', valueNum: 6.0, unit: '10^9/L', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(overdue, REF).some((f) => f.ruleId === 'R6')).toBe(true);

    const fresh = basePatient({
      medications: overdue.medications,
      observations: [
        ...basePatient().observations,
        { id: 'd1', observedAt: daysAgo(15), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 2.2, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(fresh, REF).some((f) => f.ruleId === 'R6')).toBe(false);
  });

  it('R7: MUST trigger on DAS28 rise >= 0.6 into active range after taper; MUST NOT trigger if still in remission', () => {
    const flare = basePatient({
      medications: [{ id: 'm-tap', drugName: 'etanercept', drugClass: 'bDMARD', dose: 25, doseUnit: 'mg/wk', frequency: 'spaced', route: 'sc', startDate: daysAgo(80), status: 'tapered', isFullDose: false, source: 'test' }],
      observations: [
        ...basePatient().observations,
        { id: 'd1', observedAt: daysAgo(90), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 2.0, unit: 'score', source: 'test', provenance: 'structured' },
        { id: 'd2', observedAt: daysAgo(10), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 3.4, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(flare, REF).some((f) => f.ruleId === 'R7')).toBe(true);

    const stable = basePatient({
      medications: flare.medications,
      observations: [
        ...basePatient().observations,
        { id: 'd1', observedAt: daysAgo(90), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 1.8, unit: 'score', source: 'test', provenance: 'structured' },
        { id: 'd2', observedAt: daysAgo(10), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 2.1, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(stable, REF).some((f) => f.ruleId === 'R7')).toBe(false);
  });

  it('R8: MUST trigger when last disease-activity score > 210 days ago; MUST NOT trigger when recent', () => {
    const gap = basePatient({
      observations: [
        { id: 'd1', observedAt: daysAgo(250), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 2.2, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(gap, REF).some((f) => f.ruleId === 'R8')).toBe(true);

    const recent = basePatient({
      observations: [
        { id: 'd1', observedAt: daysAgo(60), category: 'disease_activity', code: 'DAS28-CRP', valueNum: 2.2, unit: 'score', source: 'test', provenance: 'structured' },
      ],
    });
    expect(evaluatePatientRules(recent, REF).some((f) => f.ruleId === 'R8')).toBe(false);
  });
});
