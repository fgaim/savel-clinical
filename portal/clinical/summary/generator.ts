/**
 * Pre-Visit Summary Generator with Source Linking & Safety Guardrails (Section 4.6).
 * - Every factual sentence must link to a valid timeline/flag source ref (R1..Rn).
 * - Unsupported factual sentences are dropped automatically.
 * - Output is checked against the no-treatment-instruction guardrail.
 */
import { Citations } from '@/lib/citations';
import { writeText } from '@/lib/llm';
import { resolvePrompt } from '@/lib/prompts';
import { ensureClinicalPromptsRegistered } from '@/clinical/prompts';
import type { EvaluatedFlag, ExtractedFactCandidate, PatientTimelineSnapshot } from '@/clinical/types';

export interface SummarySourceRef {
  ref: string;
  url: string;
  label: string;
}

export interface VerifiedSummaryResult {
  markdown: string;
  claimsTotal: number;
  claimsLinked: number;
  claimsDropped: number;
  sources: SummarySourceRef[];
  model: string;
  promptVersion: string;
  guardrailPassed: boolean;
  guardrailViolations: string[];
}

const IMPERATIVE_INSTRUCTION_RE =
  /\b(reduce\s+(?:the\s+)?dose|stop\s+taking|discontinue\s+(?:immediately|now)|increase\s+(?:the\s+)?dose|prescribe\s+\w+|switch\s+patient\s+to|start\s+\w+\s+immediately)\b/gi;

export function checkNoInstructionGuardrail(text: string): { passed: boolean; violations: string[] } {
  const matches = [...text.matchAll(IMPERATIVE_INSTRUCTION_RE)].map((m) => m[0]);
  return { passed: matches.length === 0, violations: matches };
}

/**
 * Deterministic sentence-level source-link verifier (Section 4.6 & Section 5).
 * Drops any non-heading factual sentence that does not carry a valid known citation ref.
 */
export function enforceSourceLinkedClaims(
  markdownWithRefs: string,
  cites: Citations,
): { filteredMarkdown: string; claimsTotal: number; claimsLinked: number; claimsDropped: number } {
  const validRefPattern = /\[[^\]]+\]\((R\d+)\)/g;
  const lines = markdownWithRefs.split('\n');
  let claimsTotal = 0;
  let claimsLinked = 0;
  let claimsDropped = 0;
  const keptLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      keptLines.push(line);
      continue;
    }

    // Split bullet or paragraph into sentences while preserving prefix
    const prefixMatch = line.match(/^(\s*[-*]\s+)/);
    const prefix = prefixMatch ? prefixMatch[1]! : '';
    const body = prefix ? line.slice(prefix.length) : line;
    const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z\[]|\*\*)/).filter(Boolean);
    const keptSentences: string[] = [];

    for (const s of sentences) {
      claimsTotal++;
      const refs = [...s.matchAll(validRefPattern)].map((m) => m[1]!);
      const hasValidRef = refs.some((r) => cites.entries().some((e) => e.ref === r));
      if (hasValidRef) {
        claimsLinked++;
        keptSentences.push(s);
      } else {
        claimsDropped++;
      }
    }

    if (keptSentences.length > 0) {
      keptLines.push(`${prefix}${keptSentences.join(' ')}`);
    }
  }

  const resolved = cites.resolve(keptLines.join('\n')).markdown;
  return { filteredMarkdown: resolved, claimsTotal, claimsLinked, claimsDropped };
}

export async function generatePreVisitSummary(
  patient: PatientTimelineSnapshot,
  flags: EvaluatedFlag[],
  conflicts: ExtractedFactCandidate[],
  opts: { useLlm?: boolean } = {},
): Promise<VerifiedSummaryResult> {
  ensureClinicalPromptsRegistered();
  const cites = new Citations();
  const baseUrl = `/patients/${patient.id}`;

  const dasObs = patient.observations
    .filter((o) => o.code === 'DAS28-CRP' && o.valueNum !== null)
    .sort((a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime());
  const latestDas = dasObs.at(-1);
  const prevDas = dasObs.length >= 2 ? dasObs.at(-2) : null;
  const activeMeds = patient.medications.filter((m) => m.status !== 'stopped');
  const latestLabs = patient.observations
    .filter((o) => o.category === 'safety_lab')
    .sort((a, b) => new Date(b.observedAt).getTime() - new Date(a.observedAt).getTime())
    .slice(0, 3);

  const evidenceLines: string[] = [];
  if (latestDas) {
    const r = cites.ref(`${baseUrl}#obs-${latestDas.id}`, `DAS28-CRP ${latestDas.valueNum} (${latestDas.observedAt.slice(0, 10)})`);
    evidenceLines.push(`[${r}] Latest DAS28-CRP: ${latestDas.valueNum} on ${latestDas.observedAt.slice(0, 10)}`);
  }
  if (prevDas) {
    const r = cites.ref(`${baseUrl}#obs-${prevDas.id}`, `Prior DAS28-CRP ${prevDas.valueNum} (${prevDas.observedAt.slice(0, 10)})`);
    evidenceLines.push(`[${r}] Prior DAS28-CRP: ${prevDas.valueNum} on ${prevDas.observedAt.slice(0, 10)}`);
  }
  for (const med of activeMeds) {
    const r = cites.ref(`${baseUrl}#med-${med.id}`, `${med.drugName} ${med.dose} ${med.doseUnit}`);
    evidenceLines.push(`[${r}] Active medication: ${med.drugName} (${med.drugClass}) ${med.dose} ${med.doseUnit}, status=${med.status}, started ${med.startDate.slice(0, 10)}`);
  }
  for (const lab of latestLabs) {
    const r = cites.ref(`${baseUrl}#obs-${lab.id}`, `${lab.code} ${lab.valueNum} ${lab.unit ?? ''} (${lab.observedAt.slice(0, 10)})`);
    evidenceLines.push(`[${r}] Safety lab: ${lab.code} = ${lab.valueNum} ${lab.unit ?? ''} on ${lab.observedAt.slice(0, 10)}`);
  }
  for (const fl of flags) {
    const r = cites.ref(`${baseUrl}#flag-${fl.ruleId}`, `${fl.ruleId}: ${fl.title}`);
    evidenceLines.push(`[${r}] Active flag (${fl.severity}, ${fl.ruleId} v${fl.ruleVersion}): ${fl.promptForReview}`);
  }
  for (const c of conflicts.filter((x) => x.conflictStatus === 'CONFLICT')) {
    const r = cites.ref(`${baseUrl}#note-${c.noteId}`, `Note conflict (${c.field})`);
    evidenceLines.push(`[${r}] Structured-vs-note conflict: ${c.conflictDetail ?? c.sourceQuote}`);
  }

  let draftWithRefs = '';
  let model = 'deterministic-brief-v1';
  let promptVersion = '1.0.0';

  if (opts.useLlm) {
    try {
      const p = await resolvePrompt('clinical.pre_visit_summary', {
        patient_label: `${patient.givenName} ${patient.familyName} (${patient.syntheticId})`,
      });
      promptVersion = p.version;
      const res = await writeText(
        p.text,
        `PATIENT: ${patient.syntheticId}, ${patient.sex}, region ${patient.region}, diagnosed ${patient.diagnosisDate}\n\nEVIDENCE REFS:\n${evidenceLines.join('\n')}`,
        {
          agent: 'pre-visit-summary',
          promptKey: 'clinical.pre_visit_summary',
          promptVersion: p.version,
          inputRef: `patient:${patient.id}`,
          task: 'writer',
        },
      );
      draftWithRefs = res.text;
      model = res.model;
    } catch {
      // Fall back to deterministic grounded brief below
    }
  }

  if (!draftWithRefs) {
    const entries = cites.entries();
    const refFor = (prefix: string) => entries.find((e) => e.url.includes(prefix))?.ref;
    const latestRef = latestDas ? refFor(`#obs-${latestDas.id}`) : null;
    const prevRef = prevDas ? refFor(`#obs-${prevDas.id}`) : null;

    const sections: string[] = [];
    sections.push('### Disease Activity Trajectory');
    if (latestDas && latestRef) {
      const trend = prevDas && prevRef
        ? ` compared with [${prevDas.valueNum} on ${prevDas.observedAt.slice(0, 10)}](${prevRef})`
        : '';
      sections.push(`- Most recent structured DAS28-CRP is [${latestDas.valueNum} on ${latestDas.observedAt.slice(0, 10)}](${latestRef})${trend}.`);
    }

    sections.push('\n### Treatment & Safety Status');
    for (const med of activeMeds) {
      const r = refFor(`#med-${med.id}`);
      if (r) {
        sections.push(`- Active ${med.drugClass}: [${med.drugName} ${med.dose} ${med.doseUnit}](${r}) (${med.status}, started ${med.startDate.slice(0, 10)}).`);
      }
    }
    if (latestLabs[0]) {
      const r = refFor(`#obs-${latestLabs[0].id}`);
      if (r) {
        sections.push(`- Latest safety monitoring lab recorded: [${latestLabs[0].code} ${latestLabs[0].valueNum} ${latestLabs[0].unit ?? ''} on ${latestLabs[0].observedAt.slice(0, 10)}](${r}).`);
      }
    }

    sections.push('\n### Items Flagged for Clinician Review');
    const reviewFlags = flags.filter((f) => f.severity !== 'INFO');
    if (reviewFlags.length === 0 && flags[0]) {
      const r = refFor(`#flag-${flags[0].ruleId}`);
      if (r) sections.push(`- No red or amber alerts active; current status is [${flags[0].title}](${r}).`);
    } else {
      for (const fl of reviewFlags) {
        const r = refFor(`#flag-${fl.ruleId}`);
        if (r) sections.push(`- **${fl.severity}** [${fl.ruleId} · ${fl.title}](${r}): ${fl.promptForReview}`);
      }
    }
    for (const c of conflicts.filter((x) => x.conflictStatus === 'CONFLICT')) {
      const r = refFor(`#note-${c.noteId}`);
      if (r) sections.push(`- **Data conflict** [${c.field}](${r}): ${c.conflictDetail ?? c.sourceQuote}`);
    }

    draftWithRefs = sections.join('\n');
  }

  const verified = enforceSourceLinkedClaims(draftWithRefs, cites);
  const guardrail = checkNoInstructionGuardrail(verified.filteredMarkdown);

  return {
    markdown: verified.filteredMarkdown,
    claimsTotal: verified.claimsTotal,
    claimsLinked: verified.claimsLinked,
    claimsDropped: verified.claimsDropped,
    sources: cites.entries(),
    model,
    promptVersion,
    guardrailPassed: guardrail.passed,
    guardrailViolations: guardrail.violations,
  };
}
