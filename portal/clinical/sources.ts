/**
 * Citable sources from a patient's record, for every generated text (summaries, explanations, the
 * assistant). Each source has an in-app link to the exact data point (the patient page anchors
 * every event as #e-<id>), a short label and the plain text a verifier can check a claim against.
 */
import type { PatientTimelineSnapshot, TimelineMedication, TimelineObservation } from '@/clinical/types';
import { SAFETY_LABEL, safetyValue } from '@/clinical/safety';

export type Source = { id: string; url: string; label: string; text: string; date: string; value?: number | null; code?: string; kind: 'observation' | 'medication' | 'note' | 'flag' | 'questionnaire' | 'guideline' | 'fact' };

const d = (iso: string) => iso.slice(0, 10);
export const eventUrl = (patientId: string, eventId: string) => `/patients/${patientId}#e-${eventId}`;

const UNIT: Record<string, string> = { score: '', mm: ' mm', 'mg/L': ' mg/L', 'mm/h': ' mm/h', joints: '' };
const CODE_LABEL: Record<string, string> = { 'DAS28-CRP': 'DAS28-CRP', CDAI: 'CDAI', 'HAQ-DI': 'HAQ-DI', 'PAIN-VAS': 'Pain VAS', 'FATIGUE-VAS': 'Fatigue VAS', TJC28: 'Tender joints (28)', SJC28: 'Swollen joints (28)', CRP: 'CRP', ESR: 'ESR', CBC: 'WBC', HB: 'Haemoglobin', PLT: 'Platelets', ALT: 'ALT', CREATININE: 'Creatinine', PGA: 'Patient global', EGA: 'Evaluator global', ...SAFETY_LABEL };
export const codeLabel = (code: string) => CODE_LABEL[code] ?? code;

export function observationSource(patientId: string, o: TimelineObservation): Source {
  const v = o.valueNum ?? safetyValue(o.code, o.valueText).toLowerCase();
  const unit = o.unit ? (UNIT[o.unit] ?? ` ${o.unit}`) : '';
  const flag = o.valueNum !== null && o.refHigh != null && o.valueNum > o.refHigh ? ' (above reference)' : o.valueNum !== null && o.refLow != null && o.valueNum < o.refLow ? ' (below reference)' : '';
  const reported = o.provenance === 'patient_reported' ? ', patient-reported' : '';
  return { id: o.id, url: eventUrl(patientId, o.id), value: o.valueNum, code: o.code, label: `${codeLabel(o.code)} ${v}, ${d(o.observedAt)}`, text: `${codeLabel(o.code)} ${v}${unit}${flag} on ${d(o.observedAt)}${reported}.`, date: o.observedAt, kind: 'observation' };
}

export function medicationSource(patientId: string, m: TimelineMedication): Source {
  const period = m.endDate ? `from ${d(m.startDate)} to ${d(m.endDate)}` : `since ${d(m.startDate)} (ongoing)`;
  const kind = m.status === 'tapered' ? 'reduced dose' : m.status === 'stopped' ? 'stopped' : m.isFullDose ? 'full dose' : 'reduced dose';
  return {
    id: m.id, url: eventUrl(patientId, m.id), label: `${m.drugName} ${m.dose} ${m.doseUnit} ${m.frequency}, ${d(m.startDate)}`, date: m.startDate, kind: 'medication',
    text: `${m.drugName} (${m.drugClass}) ${m.dose} ${m.doseUnit} ${m.frequency}, ${kind}, ${period}.${m.changeReason ? ` Reason: ${m.changeReason}.` : ''}${m.taperingReviewAt ? ` Tapering review documented ${d(m.taperingReviewAt)}.` : ''}`,
  };
}

/**
 * The sources a pre-visit brief may use: the last 15 months of activity scores and PROs, every
 * medication regimen running or changed in that time, the latest safety labs, the last notes, and
 * the given flags and patient submissions.
 */
export function patientSources(p: PatientTimelineSnapshot, opts: { months?: number; ref?: Date } = {}): Source[] {
  const ref = opts.ref ?? new Date();
  const since = new Date(ref.getTime() - (opts.months ?? 15) * 30 * 86_400_000);
  const out: Source[] = [];
  const recent = p.observations.filter((o) => new Date(o.observedAt) >= since);
  for (const o of recent.filter((o) => ['DAS28-CRP', 'CDAI', 'HAQ-DI', 'PAIN-VAS', 'CRP', 'SJC28', 'TJC28'].includes(o.code))) out.push(observationSource(p.id, o));
  for (const code of ['HB', 'CBC', 'PLT', 'ALT', 'CREATININE']) {
    const last = [...p.observations].filter((o) => o.code === code).at(-1);
    if (last) out.push(observationSource(p.id, last));
  }
  for (const m of p.medications.filter((m) => !m.endDate || new Date(m.endDate) >= since || new Date(m.startDate) >= since)) out.push(medicationSource(p.id, m));
  for (const n of p.notes.slice(-3)) out.push({ id: n.id, url: eventUrl(p.id, n.id), label: `Note ${d(n.authoredAt)}${n.authorName ? `, ${n.authorName}` : ''}`, text: n.rawText, date: n.authoredAt, kind: 'note' });
  return out;
}

export type FlagLike = { id: string; ruleId: string; ruleVersion: string; severity: string; title: string; promptForReview: string; citationKey: string; citationText: string; computedValues: unknown; status: string };

export function flagSource(f: FlagLike): Source {
  return { id: f.id, url: `/flags/${f.id}`, label: `${f.ruleId} ${f.title}`, text: `Flag ${f.ruleId} (rule version ${f.ruleVersion}, ${f.severity.toLowerCase()}, ${f.status.toLowerCase()}): ${f.promptForReview} Citation ${f.citationKey}: ${f.citationText}`, date: new Date().toISOString(), kind: 'flag' };
}
