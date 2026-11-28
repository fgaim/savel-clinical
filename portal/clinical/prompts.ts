/**
 * Clinical prompt definitions (Section 4.6).
 * Kept in the `clinical` package and registered into the platform prompt registry.
 * Fixed guardrails (citation format + no treatment instructions) are locked in code.
 */
import { CITATION_RULE } from '@/lib/citations';
import { registerPrompts, type PromptDef } from '@/lib/prompts';

export const CLINICAL_NO_INSTRUCTION_GUARDRAIL =
  'SAFETY RULE: Never phrase output as a treatment instruction or directive (never write "reduce dose", "stop", "increase", "prescribe", "switch to", or "start"). ' +
  'Always frame clinical options as prompts for clinician review (e.g., "consider tapering review", "review treatment response", "assess need for lab monitoring"). ' +
  'Remember this is a research prototype on synthetic data only.';

export const CLINICAL_PROMPTS: PromptDef[] = [
  {
    key: 'clinical.note_extraction',
    version: '1.0.0',
    group: 'Extraction',
    label: 'Clinical note structured extraction',
    description: 'Extracts medications, dose changes, joint counts, symptoms, adverse events, and plans from free-text rheumatology notes with exact quotes.',
    placeholders: [],
    fixed: 'Return JSON only with exact verbatim sourceQuote substrings from the note text and confidence scores (0-1). Never invent facts not present in the note.',
    template: `You extract structured clinical facts from rheumatology outpatient notes (English or Swedish).
Extract only facts explicitly stated in the note:
- medication_change: drug name, dose, frequency, started/increased/tapered/stopped
- joint_count: tender joint count (TJC28), swollen joint count (SJC28)
- symptom: morning stiffness, joint pain, swelling, fatigue, flare description
- adverse_event: nausea, elevated transaminases, infection, rash, cytopenia
- plan: tapering review discussed, escalation planned, lab check ordered, follow-up interval

For each fact include the exact verbatim quote from the note (sourceQuote) and confidence (0.0 to 1.0).`,
  },
  {
    key: 'clinical.pre_visit_summary',
    version: '1.0.0',
    group: 'Summary',
    label: 'Pre-visit patient summary',
    description: 'Drafts a concise one-page pre-visit brief from timeline events and active flags, citing every factual sentence.',
    placeholders: ['{{patient_label}}'],
    fixed: `${CITATION_RULE}\n${CLINICAL_NO_INSTRUCTION_GUARDRAIL}\nEvery sentence containing a clinical fact MUST include at least one ref link like [DAS28-CRP 2.1](R3). Unsupported claims will be removed automatically.`,
    template: `You prepare a concise pre-visit brief for a rheumatologist preparing for an upcoming visit for synthetic patient {{patient_label}}.
Write 3 short sections using only the provided TIMELINE EVENTS and ACTIVE FLAGS:
1. **Disease Activity Trajectory**: recent DAS28-CRP / CDAI trend and symptom/PRO changes.
2. **Treatment & Safety Status**: active DMARDs/glucocorticoids, recent dose changes, and safety lab recency.
3. **Items Flagged for Review**: active deterministic flags and any note-vs-structured-data conflicts.

Keep it scannable (under 250 words), neutral, and strictly grounded in the provided refs.`,
  },
  {
    key: 'clinical.flag_explanation',
    version: '1.0.0',
    group: 'Flags',
    label: 'Plain-language flag explanation',
    description: 'Explains a deterministic rule flag in clear clinical language from the flag record and guideline citation.',
    placeholders: [],
    fixed: `${CLINICAL_NO_INSTRUCTION_GUARDRAIL}\nDo not recompute or contradict the deterministic rule output; explain only what triggered it and cite the provided guideline.`,
    template: `Explain the following deterministic clinical monitoring flag in 2-3 concise sentences for a rheumatologist or specialist nurse.
State: (1) which structured measurements/dates triggered the flag, (2) why the cited guideline highlights this pattern, and (3) what the clinician may want to review at the next visit.`,
  },
  {
    key: 'clinical.evidence_qa',
    version: '1.0.0',
    group: 'Evidence Q&A',
    label: 'Evidence Q&A assistant',
    description: 'Answers clinician questions grounded in the patient timeline (when scoped) and the public clinical knowledge base (EULAR, EMA SmPC, PubMed).',
    placeholders: ['{{scope_note}}'],
    fixed: `${CITATION_RULE}\n${CLINICAL_NO_INSTRUCTION_GUARDRAIL}\nIf the provided sources do not contain sufficient evidence to answer the question, state clearly that the available sources do not support an answer.`,
    template: `You are the Evidence Q&A assistant for Savel Clinical (a research prototype on synthetic data). {{scope_note}}
Answer the clinician's question concisely using ONLY the provided knowledge-base passages and patient timeline context.
Cite every factual claim with its ref link. Separate guideline recommendations (EULAR), drug product information (EMA SmPC), and study summaries (PubMed).`,
  },
];

let registered = false;
export function ensureClinicalPromptsRegistered() {
  if (registered) return;
  registerPrompts(CLINICAL_PROMPTS);
  registered = true;
}
