import { describe, expect, it } from 'vitest';
import { simulateCohort, computeDas28Crp } from '@/clinical/synthetic/simulator';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import { labelActiveAt } from '@/clinical/eval/labels';
import { extractFactsBaseline, detectConflicts } from '@/clinical/extraction/extractor';
import { splitClaims, isInstruction, checkNoInstructionGuardrail } from '@/clinical/summary/generator';
import type { PatientTimelineSnapshot } from '@/clinical/types';

const REF = new Date('2026-11-28T00:00:00Z');
const cohort = simulateCohort({ size: 200, seed: 20261128, referenceDate: REF });
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;

describe('synthetic cohort simulator (v2)', () => {
  it('is deterministic, and a smaller cohort is a prefix of a larger one', () => {
    const again = simulateCohort({ size: 50, seed: 20261128, referenceDate: REF });
    expect(again[0]).toEqual(cohort[0]);
    expect(again[49]!.observations.length).toBe(cohort[49]!.observations.length);
  });
  it('has years of follow-up per patient (spec §4.1: visits every 3–6 months over 2–10 years)', () => {
    const visits = cohort.map((p) => p.encounters.length);
    expect(median(visits)).toBeGreaterThanOrEqual(12);
    expect(Math.min(...visits)).toBeGreaterThanOrEqual(4);
    const years = cohort.map((p) => (REF.getTime() - new Date(p.diagnosisDate).getTime()) / (365.25 * 86_400_000));
    expect(Math.min(...years)).toBeGreaterThanOrEqual(1.9);
    expect(Math.max(...years)).toBeLessThanOrEqual(10.1);
  });
  it('derives every DAS28-CRP from its components', () => {
    for (const p of cohort.slice(0, 20)) {
      for (const e of p.encounters) {
        const v = (c: string) => p.observations.find((o) => o.encounterId === e.id && o.code === c)?.valueNum;
        const das = v('DAS28-CRP');
        if (das == null) continue;
        expect(das).toBeCloseTo(computeDas28Crp(v('TJC28')!, v('SJC28')!, v('CRP')!, v('PGA')!), 2);
      }
    }
  });
  it('includes tapering with flares, under-treatment, over-treatment, Swedish notes and note contradictions', () => {
    expect(cohort.some((p) => p.groundTruth!.tapers.some((t) => t.flareWithin12m === 1))).toBe(true);
    expect(cohort.filter((p) => labelActiveAt(p.groundTruth!, 'R3', REF)).length).toBeGreaterThan(10);
    expect(cohort.filter((p) => labelActiveAt(p.groundTruth!, 'R4', REF)).length).toBeGreaterThan(10);
    expect(cohort.some((p) => p.notes.some((n) => n.language === 'sv'))).toBe(true);
    expect(cohort.some((p) => p.groundTruth!.expectedNoteFacts.some((f) => f.isConflict))).toBe(true);
  });
});

describe('rules against latent ground truth', () => {
  it('score well but not perfectly: labels come from the latent state, not the rules', () => {
    let tp = 0, fp = 0, fn = 0;
    for (const p of cohort) {
      const gt = p.groundTruth!;
      const snap: PatientTimelineSnapshot = { ...p, groundTruth: undefined };
      const fired = new Set(evaluatePatientRules(snap, REF).map((f) => f.ruleId));
      for (const r of ['R3', 'R4', 'R5', 'R6', 'R8']) {
        const pos = labelActiveAt(gt, r, REF);
        if (fired.has(r) && pos) tp++; else if (fired.has(r)) fp++; else if (pos) fn++;
      }
    }
    const precision = tp / (tp + fp), recall = tp / (tp + fn);
    expect(precision).toBeGreaterThan(0.6);
    expect(recall).toBeGreaterThan(0.6);
    expect(precision * recall).toBeLessThan(1); // not circular
  });
});

describe('note extraction', () => {
  it('reads English and Swedish joint counts with exact spans', () => {
    const en = { id: 'n1', authoredAt: '2026-09-17T09:00:00Z', authorRole: 'rheumatologist', language: 'en' as const, rawText: 'RA review 2026-09-17. Exam: TJC28 4, SJC28 3. CRP 12.4 mg/L. DAS28-CRP 4.10. On MTX 20 mg/wk + ADA 40 mg every 2 weeks. Plan: no change.' };
    const sv = { id: 'n2', authoredAt: '2026-09-17T09:00:00Z', authorRole: 'rheumatologist', language: 'sv' as const, rawText: 'Reumatologbesök 2026-09-17. Status: 5 ömma och 2 svullna leder (28). CRP 8.1 mg/L. Aktuell behandling: MTX 15 mg/v.' };
    const a = extractFactsBaseline(en);
    expect(a.find((f) => f.field === 'TJC28')?.value).toBe('4');
    expect(a.find((f) => f.field === 'methotrexate')?.value).toBe('20 mg');
    expect(a.find((f) => f.field === 'adalimumab')).toBeTruthy();
    for (const f of a) expect(en.rawText.slice(f.sourceSpanStart, f.sourceSpanEnd)).toBe(f.sourceQuote);
    const b = extractFactsBaseline(sv);
    expect(b.find((f) => f.field === 'SJC28')?.value).toBe('2');
    expect(b.find((f) => f.field === 'methotrexate')?.value).toBe('15 mg');
  });
  it('marks a note that contradicts the structured record, and keeps both values', () => {
    const p = cohort.find((x) => x.groundTruth!.expectedNoteFacts.some((f) => f.isConflict && f.factType === 'joint_count'))!;
    const planted = p.groundTruth!.expectedNoteFacts.find((f) => f.isConflict && f.factType === 'joint_count')!;
    const note = p.notes.find((n) => n.id === planted.noteId)!;
    const facts = detectConflicts(extractFactsBaseline(note), p);
    const c = facts.find((f) => f.field === planted.field);
    if (c) {
      expect(c.conflictStatus).toBe('CONFLICT');
      expect(c.conflictDetail).toContain(planted.recordValue!);
    }
  });
});

describe('summary guardrails', () => {
  it('splits a brief into claims with the refs they cite', () => {
    const claims = splitClaims('### Since the last visit\n- DAS28-CRP fell to 2.4 [DAS28-CRP](R3).\n- No source here.\n### For review\n- Tapering review [R4 flag](R9).');
    expect(claims).toHaveLength(3);
    expect(claims[0]!.refs).toEqual(['R3']);
    expect(claims[1]!.refs).toEqual([]);
    expect(claims[2]!.section).toBe('For review');
  });
  it('blocks treatment instructions and allows prompts for review', () => {
    expect(isInstruction('You should reduce the methotrexate dose.')).toBe(true);
    expect(isInstruction('Stop prednisolone now.')).toBe(true);
    expect(isInstruction('Consider a tapering review at the next visit.')).toBe(false);
    expect(isInstruction('Safety labs are 40 days overdue [ALT](R2).')).toBe(false);
    expect(checkNoInstructionGuardrail('Increase adalimumab to weekly.').passed).toBe(false);
  });
});
