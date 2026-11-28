/**
 * Note fact extraction and conflict detection (spec §4.2).
 *
 * Two extractors share one fact shape (clinical/types.ts ExtractedFactCandidate):
 *   - the baseline: deterministic patterns for English and Swedish notes (offline, CI, and the
 *     comparison point in Evaluation);
 *   - the LLM extractor (via LMGuard), which reads abbreviations, Swedish and free phrasing.
 * Each fact keeps its exact quote and character span in the note, and a confidence. Facts are then
 * compared with the structured record for the same date: a disagreement is kept on both sides and
 * marked CONFLICT. Structured data is never overwritten.
 */
import { z } from 'zod';
import { parseJson } from '@/lib/llm';
import { versionedPrompt } from '@/lib/prompts';
import '@/clinical/prompts';
import type { ExtractedFactCandidate, FactType, PatientTimelineSnapshot, TimelineNote } from '@/clinical/types';

const DRUG_ALIASES: Record<string, string> = {
  mtx: 'methotrexate', methotrexate: 'methotrexate', ssz: 'sulfasalazine', sulfasalazine: 'sulfasalazine', hcq: 'hydroxychloroquine', hydroxychloroquine: 'hydroxychloroquine',
  lef: 'leflunomide', leflunomide: 'leflunomide', ada: 'adalimumab', adalimumab: 'adalimumab', etn: 'etanercept', etanercept: 'etanercept', czp: 'certolizumab', certolizumab: 'certolizumab',
  tcz: 'tocilizumab', tocilizumab: 'tocilizumab', aba: 'abatacept', abatacept: 'abatacept', rtx: 'rituximab', rituximab: 'rituximab', tofa: 'tofacitinib', tofacitinib: 'tofacitinib',
  bari: 'baricitinib', baricitinib: 'baricitinib', upa: 'upadacitinib', upadacitinib: 'upadacitinib', pred: 'prednisolone', prednisolone: 'prednisolone', prednisolon: 'prednisolone',
};
const DRUG_RE = new RegExp(`\\b(${Object.keys(DRUG_ALIASES).join('|')})\\b\\s+(\\d+(?:[.,]\\d+)?)\\s*mg`, 'gi');

export const canonicalDrug = (s: string) => DRUG_ALIASES[s.toLowerCase().trim()] ?? s.toLowerCase().trim();

function span(text: string, quote: string): { start: number; end: number } | null {
  const i = text.indexOf(quote);
  if (i >= 0) return { start: i, end: i + quote.length };
  const j = text.toLowerCase().indexOf(quote.toLowerCase());
  return j >= 0 ? { start: j, end: j + quote.length } : null;
}

function fact(note: TimelineNote, factType: FactType, field: string, value: string, quote: string, confidence: number, unit: string | null = null): ExtractedFactCandidate | null {
  const s = span(note.rawText, quote);
  if (!s) return null;
  return { noteId: note.id, factType, field, value, unit, sourceSpanStart: s.start, sourceSpanEnd: s.end, sourceQuote: note.rawText.slice(s.start, s.end), confidence, conflictStatus: 'NONE' };
}

/** Deterministic baseline extractor (English and Swedish note styles). */
export function extractFactsBaseline(note: TimelineNote): ExtractedFactCandidate[] {
  const t = note.rawText;
  const out: (ExtractedFactCandidate | null)[] = [];
  const push = (...a: Parameters<typeof fact>) => out.push(fact(...a));
  let m: RegExpMatchArray | null;
  // Joint counts: "TJC28 4, SJC28 2" | "TJC 4 SJC 2" | "4 tender / 2 swollen" | "4 ömma och 2 svullna"
  if ((m = t.match(/TJC(?:28)?\s*(\d+)/i))) push(note, 'joint_count', 'TJC28', m[1]!, m[0], 0.95, 'joints');
  if ((m = t.match(/SJC(?:28)?\s*(\d+)/i))) push(note, 'joint_count', 'SJC28', m[1]!, m[0], 0.95, 'joints');
  if ((m = t.match(/(\d+)\s+tender\s*\/\s*(\d+)\s+swollen/i))) { push(note, 'joint_count', 'TJC28', m[1]!, m[0], 0.9, 'joints'); push(note, 'joint_count', 'SJC28', m[2]!, m[0], 0.9, 'joints'); }
  if ((m = t.match(/(\d+)\s+ömma\s+och\s+(\d+)\s+svullna/i))) { push(note, 'joint_count', 'TJC28', m[1]!, m[0], 0.9, 'joints'); push(note, 'joint_count', 'SJC28', m[2]!, m[0], 0.9, 'joints'); }
  // Labs and scores
  if ((m = t.match(/CRP\s+(\d+(?:[.,]\d+)?)/i))) push(note, 'lab_value', 'CRP', m[1]!.replace(',', '.'), m[0], 0.92, 'mg/L');
  if ((m = t.match(/DAS28(?:-CRP)?\s*=?\s*(\d+(?:[.,]\d+)?)/i))) push(note, 'score', 'DAS28-CRP', m[1]!.replace(',', '.'), m[0], 0.93);
  if ((m = t.match(/HAQ\s+(\d+(?:[.,]\d+)?)/i))) push(note, 'score', 'HAQ-DI', m[1]!.replace(',', '.'), m[0], 0.9);
  if ((m = t.match(/ALT\s+(\d+(?:[.,]\d+)?)/i))) push(note, 'lab_value', 'ALT', m[1]!.replace(',', '.'), m[0], 0.85, 'µkat/L');
  // Symptoms
  if ((m = t.match(/(?:morning stiffness|morgonstelhet)\s*(?:ca\s*)?~?(\d+)\s*min/i))) push(note, 'symptom', 'morning_stiffness_min', m[1]!, m[0], 0.85, 'min');
  else if ((m = t.match(/no morning stiffness|no EMS|ingen morgonstelhet/i))) push(note, 'symptom', 'morning_stiffness_min', '0', m[0], 0.8, 'min');
  if ((m = t.match(/pain(?: VAS)?\s+(\d+)(?:\/100)?|smärta VAS\s+(\d+)/i))) push(note, 'symptom', 'pain_vas', m[1] ?? m[2]!, m[0], 0.85, 'mm');
  // Medications in the current-regimen sentence (the change sentence is handled below)
  const regimen = t.match(/(?:Current meds|On|Rx|Aktuell behandling):\s*([^.]+)\./i) ?? t.match(/\bOn\s+([^.]+)\./);
  if (regimen) {
    for (const d of regimen[1]!.matchAll(DRUG_RE)) push(note, 'medication', canonicalDrug(d[1]!), `${d[2]!.replace(',', '.')} mg`, d[0], 0.88, 'mg');
  }
  if ((m = t.match(/(?:Prednisolone|Pred|Prednisolon)\s+(\d+(?:[.,]\d+)?)\s*mg\/(?:day|d)/))) push(note, 'medication', 'prednisolone', `${m[1]!.replace(',', '.')} mg`, m[0], 0.88, 'mg');
  if ((m = t.match(/No steroids|Off prednisolone|Ingen kortison/i))) push(note, 'medication', 'prednisolone', '0 mg', m[0], 0.8, 'mg');
  // Medication changes
  const change: [RegExp, string][] = [
    [/\b(?:Start|Insätter)\s+(\w+)/i, 'start'], [/\b(?:Increase|Höjer)\s+(\w+)/i, 'increase'], [/\b(?:Add|Lägger till)\s+(\w+)/i, 'add'], [/\b(?:Switch to|Byter till)\s+(\w+)/i, 'switch'],
    [/taper (\w+)|nedtrappning av (\w+)/i, 'taper'], [/\b(?:Stop|Sätter ut)\s+(\w+)/i, 'stop'], [/back to full-dose (\w+)|åter full dos (\w+)/i, 're_escalate'],
  ];
  for (const [re, kind] of change) {
    if ((m = t.match(re))) {
      const drug = canonicalDrug(m[1] ?? m[2] ?? '');
      if (DRUG_ALIASES[drug] || Object.values(DRUG_ALIASES).includes(drug)) push(note, 'medication_change', kind, drug, m[0], 0.8);
    }
  }
  if ((m = t.match(/Prednisolone\s+\d+\s*mg[^.]*as bridge|Prednisolon\s+\d+[^.]*som brygga/i))) push(note, 'medication_change', 'gc_bridge', 'prednisolone', m[0], 0.8);
  if ((m = t.match(/Prednisolone stopped|Prednisolon utsatt/i))) push(note, 'medication_change', 'gc_stop', 'prednisolone', m[0], 0.85);
  // Adverse events
  if ((m = t.match(/(?:AE|Biverkan):\s*([^.]+)\./i))) push(note, 'adverse_event', 'adverse_event', m[1]!.trim(), m[0], 0.85);
  return out.filter((x): x is ExtractedFactCandidate => !!x);
}

const LlmFacts = z.object({
  facts: z.array(z.object({
    factType: z.enum(['joint_count', 'lab_value', 'score', 'medication', 'medication_change', 'symptom', 'adverse_event', 'plan']),
    field: z.string().min(1).max(60),
    value: z.string().max(120),
    unit: z.string().max(20).nullable().optional(),
    quote: z.string().min(1).max(400),
    confidence: z.number().min(0).max(1),
  })),
});

/** LLM extractor via LMGuard. Facts whose quote is not in the note are dropped (no invented facts). */
export async function extractFactsLlm(note: TimelineNote, subjectRef: string): Promise<{ facts: ExtractedFactCandidate[]; model: string; promptVersion: string; dropped: number }> {
  const p = await versionedPrompt('clinical.extraction');
  const { data, model } = await parseJson(p.text, `Note (${note.language === 'sv' ? 'Swedish' : 'English'}, ${note.authoredAt.slice(0, 10)}):\n<note>\n${note.rawText}\n</note>`, LlmFacts, 'extraction', 'extraction', 4000, { promptKey: p.key, promptVersion: p.version, subjectRef });
  let dropped = 0;
  const facts: ExtractedFactCandidate[] = [];
  for (const f of data.facts) {
    const field = f.factType === 'medication' ? canonicalDrug(f.field) : f.field;
    const value = f.factType === 'medication_change' ? canonicalDrug(f.value) : f.value;
    const c = fact(note, f.factType, field, value, f.quote.trim(), Math.round(f.confidence * 100) / 100, f.unit ?? null);
    if (c) facts.push(c);
    else dropped++;
  }
  return { facts, model, promptVersion: p.version, dropped };
}

const num = (s: string) => Number(String(s).replace(',', '.').replace(/[^\d.]/g, ''));

/**
 * Compare facts with the structured record at the note's date (same encounter for exam findings,
 * regimens running that day for medications). Disagreements are marked CONFLICT with both values.
 */
export function detectConflicts(facts: ExtractedFactCandidate[], patient: PatientTimelineSnapshot): ExtractedFactCandidate[] {
  const notes = new Map(patient.notes.map((n) => [n.id, n]));
  return facts.map((f) => {
    const note = notes.get(f.noteId);
    if (!note) return f;
    const day = note.authoredAt.slice(0, 10);
    const encObs = patient.observations.filter((o) => (note.encounterId && o.encounterId === note.encounterId) || o.observedAt.slice(0, 10) === day);
    const record = (code: string) => encObs.find((o) => o.code === code)?.valueNum ?? null;
    let detail: string | null = null;
    if (f.factType === 'joint_count' || (f.factType === 'score' && f.field === 'DAS28-CRP') || (f.factType === 'lab_value' && f.field === 'CRP')) {
      const r = record(f.field);
      // Notes round scores to one decimal: a disagreement must exceed that rounding to count.
      const tol = f.factType === 'joint_count' ? 0 : f.field === 'CRP' ? 0.15 : 0.11;
      if (r !== null && Math.abs(num(f.value) - r) > tol) detail = `Note states ${f.field} ${f.value}; structured record has ${r} for the same visit.`;
    } else if (f.factType === 'medication') {
      const at = new Date(note.authoredAt).getTime();
      const running = patient.medications.filter((m) => new Date(m.startDate).getTime() <= at && (!m.endDate || new Date(m.endDate).getTime() > at) && m.drugName === f.field);
      const stated = num(f.value);
      if (f.field === 'prednisolone' && stated === 0 && running.length) detail = `Note says no prednisolone; structured record has prednisolone ${running[0]!.dose} mg ${running[0]!.frequency} running.`;
      else if (running.length && stated > 0 && !running.some((m) => Math.abs(m.dose - stated) < 0.01)) detail = `Note states ${f.field} ${f.value}; structured record has ${running.map((m) => `${m.dose} ${m.doseUnit}`).join(' / ')}.`;
    }
    return detail ? { ...f, conflictStatus: 'CONFLICT' as const, conflictDetail: detail } : f;
  });
}
