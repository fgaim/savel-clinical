/**
 * Clinical Note Fact Extraction & Conflict Detection (Section 4.2).
 * Extracts medications/dose changes, joint counts, symptoms, adverse events, and plans
 * with verbatim source quotes, character offsets, confidence scores, and conflict flags.
 * Never overwrites structured timeline data.
 */
import { z } from 'zod';
import { parseJson } from '@/lib/llm';
import { resolvePrompt } from '@/lib/prompts';
import { ensureClinicalPromptsRegistered } from '@/clinical/prompts';
import type { ExtractedFactCandidate, PatientTimelineSnapshot, TimelineNote } from '@/clinical/types';

const LlmFactSchema = z.object({
  facts: z.array(
    z.object({
      factType: z.enum(['medication_change', 'joint_count', 'symptom', 'adverse_event', 'plan']),
      field: z.string(),
      value: z.string(),
      unit: z.string().nullable().optional(),
      sourceQuote: z.string(),
      confidence: z.number().min(0).max(1),
    }),
  ),
});

function locateSpan(rawText: string, quote: string): { start: number; end: number } {
  const idx = rawText.indexOf(quote);
  if (idx >= 0) return { start: idx, end: idx + quote.length };
  const lowerIdx = rawText.toLowerCase().indexOf(quote.toLowerCase());
  if (lowerIdx >= 0) return { start: lowerIdx, end: lowerIdx + quote.length };
  return { start: 0, end: Math.min(rawText.length, quote.length) };
}

/** Deterministic fallback extractor for offline/CI runs and fast batch baseline. */
export function extractFactsDeterministic(note: TimelineNote): ExtractedFactCandidate[] {
  const facts: ExtractedFactCandidate[] = [];
  const text = note.rawText;

  // Joint counts: TJC28 / SJC28
  const tjcMatch = text.match(/TJC28\s+(\d+)/i);
  if (tjcMatch) {
    const span = locateSpan(text, tjcMatch[0]);
    facts.push({
      noteId: note.id,
      factType: 'joint_count',
      field: 'TJC28',
      value: tjcMatch[1]!,
      unit: 'joints',
      sourceSpanStart: span.start,
      sourceSpanEnd: span.end,
      sourceQuote: tjcMatch[0],
      confidence: 0.96,
      conflictStatus: 'NONE',
    });
  }
  const sjcMatch = text.match(/SJC28\s+(\d+)/i);
  if (sjcMatch) {
    const span = locateSpan(text, sjcMatch[0]);
    facts.push({
      noteId: note.id,
      factType: 'joint_count',
      field: 'SJC28',
      value: sjcMatch[1]!,
      unit: 'joints',
      sourceSpanStart: span.start,
      sourceSpanEnd: span.end,
      sourceQuote: sjcMatch[0],
      confidence: 0.96,
      conflictStatus: 'NONE',
    });
  }

  // Self-reduced / changed methotrexate or other DMARD dose in note text
  const selfReduce = text.match(/(?:self-reducing|reduced|tapered)\s+(methotrexate|MTX|adalimumab|etanercept|prednisolone)\s+to\s+(\d+(?:\.\d+)?)\s*(mg\/wk|mg\/v|mg\/day|mg\/2wk|mg)/i);
  if (selfReduce) {
    const drug = selfReduce[1]!.toLowerCase() === 'mtx' ? 'methotrexate' : selfReduce[1]!.toLowerCase();
    const span = locateSpan(text, selfReduce[0]);
    facts.push({
      noteId: note.id,
      factType: 'medication_change',
      field: `${drug}_dose`,
      value: `${selfReduce[2]} ${selfReduce[3]}`,
      unit: selfReduce[3],
      sourceSpanStart: span.start,
      sourceSpanEnd: span.end,
      sourceQuote: selfReduce[0],
      confidence: 0.92,
      conflictStatus: 'NONE',
    });
  }

  // Morning stiffness symptom
  const stiff = text.match(/(?:Morning stiffness|Morgonstelhet)\s+([^.]+)/i);
  if (stiff) {
    const span = locateSpan(text, stiff[0]);
    facts.push({
      noteId: note.id,
      factType: 'symptom',
      field: 'morning_stiffness',
      value: stiff[1]!.trim(),
      sourceSpanStart: span.start,
      sourceSpanEnd: span.end,
      sourceQuote: stiff[0],
      confidence: 0.88,
      conflictStatus: 'NONE',
    });
  }

  // Adverse event (e.g. nausea)
  const ae = text.match(/due to\s+(mild nausea|nausea|elevated transaminases|rash|infection)/i);
  if (ae) {
    const span = locateSpan(text, ae[0]);
    facts.push({
      noteId: note.id,
      factType: 'adverse_event',
      field: 'adverse_event',
      value: ae[1]!.toLowerCase(),
      sourceSpanStart: span.start,
      sourceSpanEnd: span.end,
      sourceQuote: ae[0],
      confidence: 0.85,
      conflictStatus: 'NONE',
    });
  }

  // Plan statement
  const plan = text.match(/Plan:\s*([^.]+(?:\.[^.]+)?)/i);
  if (plan) {
    const span = locateSpan(text, plan[0]);
    facts.push({
      noteId: note.id,
      factType: 'plan',
      field: 'stated_plan',
      value: plan[1]!.trim(),
      sourceSpanStart: span.start,
      sourceSpanEnd: span.end,
      sourceQuote: plan[0],
      confidence: 0.9,
      conflictStatus: 'NONE',
    });
  }

  return facts;
}

/**
 * Compares extracted facts against structured timeline data.
 * Marks conflicts explicitly without ever overwriting structured records.
 */
export function detectFactConflicts(
  facts: ExtractedFactCandidate[],
  patient: PatientTimelineSnapshot,
): ExtractedFactCandidate[] {
  return facts.map((f) => {
    if (f.factType === 'medication_change' && f.field.endsWith('_dose')) {
      const drug = f.field.replace(/_dose$/, '').toLowerCase();
      const structured = patient.medications.find(
        (m) => m.drugName.toLowerCase() === drug && m.status !== 'stopped',
      );
      if (structured) {
        const extractedNum = Number.parseFloat(f.value);
        if (Number.isFinite(extractedNum) && Math.abs(extractedNum - structured.dose) > 0.01) {
          return {
            ...f,
            conflictStatus: 'CONFLICT' as const,
            conflictDetail: `Note states ${drug} ${f.value}, whereas structured medication record lists ${structured.dose} ${structured.doseUnit}. Kept both; clinician verification needed.`,
          };
        }
      }
    }
    return f;
  });
}

/**
 * Extracts structured facts from a clinical note using LMGuard when enabled,
 * falling back to deterministic extraction if LLM is disabled or unreachable.
 */
export async function extractNoteFacts(
  note: TimelineNote,
  patient: PatientTimelineSnapshot,
  opts: { useLlm?: boolean } = {},
): Promise<{ facts: ExtractedFactCandidate[]; model: string; promptVersion: string }> {
  ensureClinicalPromptsRegistered();
  if (opts.useLlm) {
    try {
      const p = await resolvePrompt('clinical.note_extraction');
      const res = await parseJson(p.text, `CLINICAL NOTE (${note.language}, ${note.authoredAt}):\n${note.rawText}`, LlmFactSchema, {
        agent: 'note-extraction',
        promptKey: 'clinical.note_extraction',
        promptVersion: p.version,
        inputRef: `note:${note.id}`,
      });
      const mapped: ExtractedFactCandidate[] = res.data.facts.map((item) => {
        const span = locateSpan(note.rawText, item.sourceQuote);
        return {
          noteId: note.id,
          factType: item.factType,
          field: item.field,
          value: item.value,
          unit: item.unit ?? null,
          sourceSpanStart: span.start,
          sourceSpanEnd: span.end,
          sourceQuote: item.sourceQuote,
          confidence: item.confidence,
          conflictStatus: 'NONE',
        };
      });
      return {
        facts: detectFactConflicts(mapped, patient),
        model: res.model,
        promptVersion: p.version,
      };
    } catch {
      // Fall through to deterministic extractor so pipeline stays resilient
    }
  }

  const det = detectFactConflicts(extractFactsDeterministic(note), patient);
  return { facts: det, model: 'deterministic-v1', promptVersion: '1.0.0' };
}
