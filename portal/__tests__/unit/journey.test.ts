/** Journey replay: flags open and close on the day the nightly run would have raised them. */
import { describe, expect, it } from 'vitest';
import { flagEpisodes } from '@/clinical/journey';
import { loadDrugMonitoring, loadRuleset } from '@/clinical/config-loader';
import type { PatientTimelineSnapshot } from '@/clinical/types';

const DAY = 86_400_000;
const REF = new Date('2026-12-03T23:59:59Z').getTime();
const at = (d: number) => new Date(REF - d * DAY).toISOString();

const patient = (meds: PatientTimelineSnapshot['medications']): PatientTimelineSnapshot => ({
  id: 'J', syntheticId: 'J', givenName: 'Journey', familyName: 'Patient', birthDate: '1975-01-01', sex: 'male', region: 'Stockholm', diagnosisDate: '2019-01-01',
  rfPositive: true, acpaPositive: true, smoker: true, comorbidities: [], archetype: 'typical', encounters: [], observations: [], notes: [], medications: meds,
});
const tofa = (start: number, end?: number) => ({ id: 'm1', drugName: 'tofacitinib', drugClass: 'tsDMARD' as const, dose: 5, doseUnit: 'mg', frequency: 'twice daily', route: 'oral', startDate: at(start), endDate: end == null ? null : at(end), status: end == null ? 'active' as const : 'stopped' as const, isFullDose: true, source: 'test' });

describe('journey flag episodes', () => {
  const cfg = loadRuleset();
  const dm = loadDrugMonitoring();

  it('opens on the first night after the data supports it and closes the night it stops holding', () => {
    const eps = flagEpisodes(patient([tofa(50, 20)]), REF - 100 * DAY, REF, cfg, dm);
    const r12 = eps.filter((e) => e.ruleId === 'R12');
    expect(r12).toHaveLength(1);
    const opened = new Date(r12[0]!.opened).getTime(), closed = new Date(r12[0]!.closed!).getTime();
    expect(opened).toBeGreaterThanOrEqual(REF - 50 * DAY);
    expect(opened - (REF - 50 * DAY)).toBeLessThan(DAY);
    expect(closed).toBeGreaterThanOrEqual(REF - 20 * DAY);
    expect(closed - (REF - 20 * DAY)).toBeLessThan(DAY);
    expect(r12[0]!.prompt).toMatch(/^Consider/);
  });

  it('keeps a flag that already held on day one, opened at the start of the period, and never shows INFO', () => {
    const start = REF - 30 * DAY;
    const eps = flagEpisodes(patient([tofa(400)]), start, REF, cfg, dm);
    expect(eps.find((e) => e.ruleId === 'R12')?.opened).toBe(new Date(start).toISOString());
    expect(eps.find((e) => e.ruleId === 'R12')?.closed).toBeNull();
    expect(eps.some((e) => e.ruleId === 'R1')).toBe(false);
  });
});
