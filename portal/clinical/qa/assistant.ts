/**
 * Source-Grounded Evidence Q&A Assistant (Section 4.3 & 4.6).
 * Retrieves passage-level evidence from the knowledge base (and optional patient context),
 * cites strictly via ref links (R1..Rn), and declines when sources do not support an answer.
 */
import { Citations } from '@/lib/citations';
import { writeText } from '@/lib/llm';
import { resolvePrompt } from '@/lib/prompts';
import { passageUrl, retrieve, type Passage } from '@/lib/retrieval';
import { ensureClinicalPromptsRegistered } from '@/clinical/prompts';
import { checkNoInstructionGuardrail } from '@/clinical/summary/generator';
import type { PatientTimelineSnapshot } from '@/clinical/types';

export interface QaAnswerResult {
  answer: string;
  supported: boolean;
  citations: { ref: string; title: string; citation: string; url: string; section: string | null; license: string }[];
  model: string;
  promptVersion: string;
  guardrailPassed: boolean;
}

export async function answerClinicalQuestion(
  question: string,
  opts: { patient?: PatientTimelineSnapshot | null; useLlm?: boolean; passagesOverride?: Passage[] } = {},
): Promise<QaAnswerResult> {
  ensureClinicalPromptsRegistered();
  const passages = opts.passagesOverride ?? (await retrieve(question, 6));

  // Explicit abstention when the knowledge base has no supporting passages (Section 4.3)
  if (passages.length === 0) {
    return {
      answer:
        'The available clinical knowledge base (EULAR recommendations, EMA SmPC summaries, and curated PubMed syntheses) does not contain sufficient evidence to answer this question. Please consult primary clinical literature or add relevant public reference documents to the Knowledge Base.',
      supported: false,
      citations: [],
      model: 'abstention-gate',
      promptVersion: '1.0.0',
      guardrailPassed: true,
    };
  }

  const cites = new Citations();
  const citedList = passages.map((p) => {
    const url = passageUrl(p);
    const label = `${p.title}${p.section ? ` (${p.section})` : ''}`;
    const ref = cites.ref(url, label);
    return {
      ref,
      title: p.title,
      citation: p.citation,
      url,
      section: p.section,
      license: p.license,
      text: p.text,
      sourceType: p.sourceType,
    };
  });

  const evidenceBlock = citedList
    .map((c) => `[${c.ref}] ${c.sourceType} · ${c.citation}${c.section ? ` · ${c.section}` : ''}\n${c.text}`)
    .join('\n\n');

  const patientBlock = opts.patient
    ? `\nSCOPED SYNTHETIC PATIENT CONTEXT (${opts.patient.syntheticId}):\n- Demographics: ${opts.patient.sex}, region ${opts.patient.region}, diagnosed ${opts.patient.diagnosisDate}, RF=${opts.patient.rfPositive}, ACPA=${opts.patient.acpaPositive}\n- Comorbidities: ${opts.patient.comorbidities.join(', ') || 'none'}\n- Active meds: ${opts.patient.medications.filter((m) => m.status !== 'stopped').map((m) => `${m.drugName} ${m.dose} ${m.doseUnit}`).join(', ') || 'none'}\n`
    : '';

  let rawAnswer = '';
  let model = 'grounded-extractive-v1';
  let promptVersion = '1.0.0';

  if (opts.useLlm) {
    try {
      const p = await resolvePrompt('clinical.evidence_qa', {
        scope_note: opts.patient
          ? `This question is scoped to synthetic patient ${opts.patient.syntheticId} and the public clinical knowledge base.`
          : 'This question is scoped to the public clinical knowledge base.',
      });
      promptVersion = p.version;
      const res = await writeText(
        p.text,
        `QUESTION:\n${question}\n${patientBlock}\nKNOWLEDGE BASE PASSAGES:\n${evidenceBlock}`,
        {
          agent: 'evidence-qa',
          promptKey: 'clinical.evidence_qa',
          promptVersion: p.version,
          inputRef: opts.patient ? `patient:${opts.patient.id}` : 'kb:general',
          task: 'writer',
        },
      );
      rawAnswer = res.text;
      model = res.model;
    } catch {
      // Fall back to extractive cited synthesis below
    }
  }

  if (!rawAnswer) {
    const bullets = citedList.slice(0, 3).map((c) => `- ${c.text} ([${c.citation}](${c.ref}))`);
    rawAnswer = `Based on the public clinical knowledge base:\n\n${bullets.join('\n')}`;
  }

  const resolved = cites.resolve(rawAnswer).markdown;
  const guardrail = checkNoInstructionGuardrail(resolved);

  return {
    answer: resolved,
    supported: true,
    citations: citedList.map(({ ref, title, citation, url, section, license }) => ({
      ref,
      title,
      citation,
      url,
      section,
      license,
    })),
    model,
    promptVersion,
    guardrailPassed: guardrail.passed,
  };
}
