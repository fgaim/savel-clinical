import { describe, expect, it } from 'vitest';
import { generateSyntheticCohort } from '@/clinical/synthetic/generator';
import { runFullEvaluation } from '@/clinical/eval/harness';
import { checkNoInstructionGuardrail, enforceSourceLinkedClaims } from '@/clinical/summary/generator';
import { Citations } from '@/lib/citations';

describe('Savel Clinical Synthetic Cohort & Evaluation Pipeline', () => {
  it('generates a deterministic 200-patient synthetic RA cohort and passes all evaluation gates', async () => {
    const cohortA = generateSyntheticCohort(200, 20261128);
    const cohortB = generateSyntheticCohort(200, 20261128);
    expect(cohortA.length).toBe(200);
    expect(cohortA[0]!.syntheticId).toBe(cohortB[0]!.syntheticId);
    expect(cohortA[0]!.observations[0]!.valueNum).toBe(cohortB[0]!.observations[0]!.valueNum);

    const evalRes = await runFullEvaluation(cohortA);
    expect(evalRes.rules.macroPrecision).toBeGreaterThanOrEqual(0.95);
    expect(evalRes.rules.macroRecall).toBeGreaterThanOrEqual(0.95);
    expect(evalRes.extraction.conflictDetectionRate).toBe(1);
    expect(evalRes.summaries.sourceLinkRate).toBe(1);
    expect(evalRes.summaries.guardrailPassRate).toBe(1);
    expect(evalRes.qa.citationCorrect).toBe(4);
    expect(evalRes.qa.abstentionCorrect).toBe(1);
    expect(evalRes.riskModel.disclaimer).toContain('Experimental');
    expect(evalRes.passed).toBe(true);
  });

  it('drops unsupported summary claims and catches imperative treatment instructions', () => {
    const cites = new Citations();
    const r1 = cites.ref('/patients/p1#obs-1', 'DAS28-CRP 2.1');
    const input = `### Summary\n- Latest DAS28-CRP is [2.1](${r1}).\n- Patient should also take vitamin D without any citation.`;
    const out = enforceSourceLinkedClaims(input, cites);
    expect(out.claimsLinked).toBe(1);
    expect(out.claimsDropped).toBe(1);
    expect(out.filteredMarkdown).not.toContain('vitamin D');

    const bad = checkNoInstructionGuardrail('You should reduce dose of methotrexate immediately.');
    expect(bad.passed).toBe(false);
    expect(bad.violations.length).toBeGreaterThan(0);

    const good = checkNoInstructionGuardrail('Consider tapering review at next outpatient visit.');
    expect(good.passed).toBe(true);
  });
});
