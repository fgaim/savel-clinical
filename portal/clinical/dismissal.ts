/**
 * Structured reasons for dismissing a flag. A fixed list (rather than free text alone) makes
 * dismissals comparable across clinicians, so the Evaluation page can show a per-rule override
 * rate and separate "right flag, patient-specific exception" from "the rule or the record is wrong",
 * which is the feedback rule validation needs. The free-text note stays, optional except for "other".
 *
 * `signal` says what a dismissal tells us about the rule:
 *   - exception: the flag was correct, but this patient has a reason not to act (not a rule defect)
 *   - handled:   the flag was correct, the action happened outside the record (a documentation gap)
 *   - rule:      the clinician disagrees with the rule for this patient (a candidate false positive)
 *   - data:      the record the rule read is incomplete or wrong (a data-quality problem)
 */
export type ReasonSignal = 'exception' | 'handled' | 'rule' | 'data' | 'other';

export const DISMISS_REASONS = [
  { code: 'patient_preference', label: 'Patient’s informed choice', hint: 'Discussed; the patient prefers not to change', signal: 'exception' },
  { code: 'adverse_reaction', label: 'Adverse reaction or intolerance', hint: 'The suggested review is not possible because of a reaction', signal: 'exception' },
  { code: 'contraindication', label: 'Contraindication or physiological reason', hint: 'For example pregnancy, renal or hepatic function, infection', signal: 'exception' },
  { code: 'already_addressed', label: 'Already addressed', hint: 'Done or planned, but not in this record (another clinic, a letter)', signal: 'handled' },
  { code: 'insufficient_data', label: 'Record incomplete or incorrect', hint: 'The flag rests on missing or wrong data', signal: 'data' },
  { code: 'disagree_with_rule', label: 'Rule does not fit this patient', hint: 'Clinical disagreement with the rule’s logic or thresholds', signal: 'rule' },
  { code: 'other', label: 'Other', hint: 'Explain in the note', signal: 'other' },
] as const satisfies readonly { code: string; label: string; hint: string; signal: ReasonSignal }[];

export type DismissReasonCode = (typeof DISMISS_REASONS)[number]['code'];
export const DISMISS_CODES = DISMISS_REASONS.map((r) => r.code) as [DismissReasonCode, ...DismissReasonCode[]];
const BY_CODE = new Map<string, (typeof DISMISS_REASONS)[number]>(DISMISS_REASONS.map((r) => [r.code, r]));

/** Label for a stored reason code; dismissals made before the list existed have none. */
export const reasonLabel = (code: string | null | undefined) => (code ? (BY_CODE.get(code)?.label ?? code) : 'Free text (before structured reasons)');
export const reasonSignal = (code: string | null | undefined): ReasonSignal => (code ? (BY_CODE.get(code)?.signal ?? 'other') : 'other');

/** "Patient’s informed choice: “prefers to stay on full dose until summer”", or just the label / note. */
export function reviewReasonText(code: string | null | undefined, note: string | null | undefined): string | null {
  if (!code) return note ?? null;
  const l = reasonLabel(code);
  return note ? `${l}: “${note}”` : l;
}

/** Validates a dismissal: a known code is required, and "other" needs a note. */
export function parseDismissal(code: unknown, note: unknown): { ok: true; code: DismissReasonCode; note: string | null } | { ok: false; error: 'reasonCode' | 'reasonNote' } {
  const c = typeof code === 'string' && BY_CODE.has(code) ? (code as DismissReasonCode) : null;
  const n = typeof note === 'string' ? note.trim().slice(0, 500) || null : null;
  if (!c) return { ok: false, error: 'reasonCode' };
  if (c === 'other' && (!n || n.length < 3)) return { ok: false, error: 'reasonNote' };
  return { ok: true, code: c, note: n };
}
