/**
 * Running extraction over notes and storing facts (spec §4.2). The baseline always runs; the LLM
 * extractor runs when enabled (Admin → Configuration → Pipeline) and not in cached demo mode. Facts
 * of each extractor are stored side by side, so Evaluation can compare them.
 */
import { prisma } from '@/lib/prisma';
import { getSetting } from '@/lib/settings';
import { createLogger } from '@/lib/logger';
import { LLMUnavailable } from '@/lib/llm';
import { loadPatientSnapshot } from '@/clinical/data/snapshot';
import { detectConflicts, extractFactsBaseline, extractFactsLlm } from '@/clinical/extraction/extractor';
import type { ExtractedFactCandidate, PatientTimelineSnapshot } from '@/clinical/types';

const log = createLogger('extraction');
export const BASELINE_MODEL = 'baseline-regex-v2';

async function store(patientId: string, noteId: string, facts: ExtractedFactCandidate[], model: string, promptVersion: string) {
  await prisma.$transaction([
    prisma.extractedFact.deleteMany({ where: { noteId, extractorModel: model } }),
    prisma.extractedFact.createMany({
      data: facts.map((f) => ({
        patientId, noteId, factType: f.factType, field: f.field, value: f.value, unit: f.unit ?? null, sourceSpanStart: f.sourceSpanStart, sourceSpanEnd: f.sourceSpanEnd,
        sourceQuote: f.sourceQuote, confidence: f.confidence, conflictStatus: f.conflictStatus, conflictDetail: f.conflictDetail ?? null, extractorModel: model, promptVersion,
      })),
    }),
    prisma.clinicalNote.update({ where: { id: noteId }, data: { extractedAt: new Date() } }),
  ]);
}

/** Baseline facts for every note of these patients (bulk; used at seed time). */
export async function extractBaselineFor(patients: PatientTimelineSnapshot[]) {
  const rows = patients.flatMap((p) => detectConflicts(p.notes.flatMap((n) => extractFactsBaseline(n)), p).map((f) => ({ ...f, patientId: p.id })));
  for (let i = 0; i < rows.length; i += 5000) {
    await prisma.extractedFact.createMany({
      data: rows.slice(i, i + 5000).map((f) => ({
        patientId: f.patientId, noteId: f.noteId, factType: f.factType, field: f.field, value: f.value, unit: f.unit ?? null, sourceSpanStart: f.sourceSpanStart, sourceSpanEnd: f.sourceSpanEnd,
        sourceQuote: f.sourceQuote, confidence: f.confidence, conflictStatus: f.conflictStatus, conflictDetail: f.conflictDetail ?? null, extractorModel: BASELINE_MODEL, promptVersion: 'regex-v2',
      })),
    });
  }
  return rows.length;
}

/** Extract the given notes (or all notes of a patient) with the baseline and, when enabled, the LLM. */
export async function extractNotes(job: { noteIds?: string[]; patientId?: string }, progress?: (p: { done: number; total: number }) => void) {
  const notes = await prisma.clinicalNote.findMany({ where: job.noteIds ? { id: { in: job.noteIds } } : { patientId: job.patientId }, select: { id: true, patientId: true }, orderBy: { authoredAt: 'asc' } });
  const useLlm = (await getSetting<boolean>('llm.enabled')) && (await getSetting<boolean>('extraction.useLlm')) && !(await getSetting<boolean>('llm.cacheOnly'));
  const snapshots = new Map<string, PatientTimelineSnapshot>();
  let llmFacts = 0, baseFacts = 0, conflicts = 0, failed = 0;
  for (const [i, n] of notes.entries()) {
    let p = snapshots.get(n.patientId);
    if (!p) { p = (await loadPatientSnapshot(n.patientId))!; snapshots.set(n.patientId, p); }
    const note = p.notes.find((x) => x.id === n.id)!;
    const base = detectConflicts(extractFactsBaseline(note), p);
    await store(p.id, note.id, base, BASELINE_MODEL, 'regex-v2');
    baseFacts += base.length;
    if (useLlm) {
      try {
        const r = await extractFactsLlm(note, `note:${note.id}`);
        const withConflicts = detectConflicts(r.facts, p);
        await store(p.id, note.id, withConflicts, r.model, r.promptVersion);
        llmFacts += withConflicts.length;
        conflicts += withConflicts.filter((f) => f.conflictStatus === 'CONFLICT').length;
      } catch (e) {
        failed++;
        log.warn({ note: note.id, err: (e as Error).message }, 'LLM extraction failed; baseline kept');
        if (e instanceof LLMUnavailable) break;
      }
    }
    progress?.({ done: i + 1, total: notes.length });
  }
  return { notes: notes.length, baseFacts, llmFacts, conflicts, failed, llm: useLlm };
}
