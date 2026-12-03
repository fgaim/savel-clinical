/** Structured dismissal reasons: validation and display. */
import { describe, expect, it } from 'vitest';
import { DISMISS_REASONS, parseDismissal, reasonLabel, reasonSignal, reviewReasonText } from '@/clinical/dismissal';

describe('dismissal reasons', () => {
  it('requires a known reason code, and a note only for Other', () => {
    expect(parseDismissal(null, 'whatever')).toEqual({ ok: false, error: 'reasonCode' });
    expect(parseDismissal('made_up', '')).toEqual({ ok: false, error: 'reasonCode' });
    expect(parseDismissal('other', '  ')).toEqual({ ok: false, error: 'reasonNote' });
    expect(parseDismissal('other', 'Transferred to another clinic')).toEqual({ ok: true, code: 'other', note: 'Transferred to another clinic' });
    expect(parseDismissal('patient_preference', '')).toEqual({ ok: true, code: 'patient_preference', note: null });
  });

  it('separates patient-specific exceptions from rule and record problems', () => {
    expect(reasonSignal('patient_preference')).toBe('exception');
    expect(reasonSignal('already_addressed')).toBe('handled');
    expect(reasonSignal('disagree_with_rule')).toBe('rule');
    expect(reasonSignal('insufficient_data')).toBe('data');
    expect(reasonSignal(null)).toBe('other');
    expect(new Set(DISMISS_REASONS.map((r) => r.code)).size).toBe(DISMISS_REASONS.length);
  });

  it('formats the reason with its note, and keeps free-text dismissals from before the list', () => {
    expect(reviewReasonText('contraindication', 'eGFR 28')).toBe('Contraindication or physiological reason: “eGFR 28”');
    expect(reviewReasonText('adverse_reaction', null)).toBe('Adverse reaction or intolerance');
    expect(reviewReasonText(null, 'old free text')).toBe('old free text');
    expect(reasonLabel(null)).toBe('Free text (before structured reasons)');
  });

  it('never phrases a reason as a treatment instruction', () => {
    for (const r of DISMISS_REASONS) expect(`${r.label} ${r.hint}`).not.toMatch(/\b(reduce|stop|start|increase|taper) (the )?dose\b/i);
  });
});
