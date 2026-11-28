/**
 * Pre-visit brief (spec §4.6): what happened since the last visit, built only from timeline data
 * and active flags, with every sentence linked to its source.
 *
 * 1. Sources: the patient's recent record (clinical/sources.ts), open flags, note-vs-record
 *    conflicts and patient-reported data, each with a ref (R1…).
 * 2. The model writes the brief citing refs (it never sees or writes URLs).
 * 3. Verification, claim by claim (erena's citation-verifier pattern): a claim with no ref is
 *    dropped; a claim phrased as an instruction is dropped; the verifier model checks each
 *    remaining claim against the sources it cites, and unsupported ones are dropped. Everything
 *    dropped is stored and shown, so the reader sees what was removed and why.
 * 4. Without a reachable model (or in cached demo mode) a deterministic brief is written from the
 *    same sources, so a brief is always available.
 */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { Citations } from '@/lib/citations';
import { LLMError, parseJson, writeText } from '@/lib/llm';
import { versionedPrompt } from '@/lib/prompts';
import { getSetting } from '@/lib/settings';
import { createLogger } from '@/lib/logger';
import type { Prisma } from '@/generated/prisma/client';
import '@/clinical/prompts';
import { loadPatientSnapshot } from '@/clinical/data/snapshot';
import { flagSource, patientSources, codeLabel, type Source } from '@/clinical/sources';
import type { PatientTimelineSnapshot } from '@/clinical/types';

const log = createLogger('summary');

/** Directive verbs aimed at treatment. A prompt for review ("consider a tapering review") passes. */
const INSTRUCTION = /\b(?:you should|must|need to|we recommend|recommend(?:ed)?(?! review)|(?:^|\.\s+|:\s*)(?:start|stop|reduce|increase|switch|prescribe|discontinue|taper|escalate|add)\s)/i;
export function isInstruction(text: string): boolean {
  const t = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  if (/\bconsider\b|\breview\b|\bprompt\b/i.test(t) && !/\byou should|\bmust\b/i.test(t)) return false;
  return INSTRUCTION.test(t);
}

/** Kept for callers of the earlier API. */
export function checkNoInstructionGuardrail(text: string): { passed: boolean; violations: string[] } {
  const violations = text.split(/(?<=[.!?])\s+|\n/).filter((s) => isInstruction(s));
  return { passed: violations.length === 0, violations };
}

export type Claim = { index: number; section: string; text: string; refs: string[] };

/** Bullets (and sentences outside lists) under each ### heading, with the refs they cite. */
export function splitClaims(md: string): Claim[] {
  const claims: Claim[] = [];
  let section = '';
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^#{2,4}\s+(.+)/);
    if (h) { section = h[1]!.trim(); continue; }
    const text = line.replace(/^[-*•]\s+/, '');
    claims.push({ index: claims.length + 1, section, text, refs: [...new Set([...text.matchAll(/\b(R\d+)\b/g)].map((m) => m[1]!))] });
  }
  return claims;
}

const Verdicts = z.object({ claims: z.array(z.object({ index: z.number().int(), supported: z.boolean(), instruction: z.boolean().default(false), reason: z.string().max(400).default('') })) });

export async function verifyClaims(claims: Claim[], byRef: Map<string, Source>, subjectRef: string): Promise<Map<number, { ok: boolean; reason: string }>> {
  const out = new Map<number, { ok: boolean; reason: string }>();
  const checkable = claims.filter((c) => c.refs.length);
  if (!checkable.length) return out;
  const p = await versionedPrompt('clinical.verifier');
  const body = checkable.map((c) => `Claim ${c.index}: ${c.text.replace(/\]\((R\d+)\)/g, ']')}\nSources:\n${c.refs.map((r) => `- ${byRef.get(r)?.text ?? '(unknown source)'}`).join('\n')}`).join('\n\n');
  const { data } = await parseJson(p.text, `Today is ${new Date().toISOString().slice(0, 10)}.\n\n${body}`, Verdicts, 'verifier', 'verifier', 4000, { promptKey: p.key, promptVersion: p.version, subjectRef });
  for (const v of data.claims) out.set(v.index, { ok: v.supported && !v.instruction, reason: v.instruction ? 'Phrased as a treatment instruction.' : v.reason || 'Not supported by its cited sources.' });
  return out;
}

const fmtDate = (iso: string) => iso.slice(0, 10);

/** A brief written by code from the same sources, every bullet cited (fallback and demo mode). */
export function deterministicBrief(p: PatientTimelineSnapshot, sources: Source[], cites: Citations, lastVisit: string | null): string {
  const ref = (s: Source, anchor: string) => `[${anchor}](${cites.ref(s.url, s.label)})`;
  const obs = (code: string) => sources.filter((s) => s.kind === 'observation' && s.code === code).sort((a, b) => a.date.localeCompare(b.date));
  const lines: string[] = ['### Since the last visit'];
  const das = obs('DAS28-CRP');
  if (das.length >= 2) {
    const [a, b] = [das[0]!, das.at(-1)!];
    const va = a.value ?? 0, vb = b.value ?? 0;
    lines.push(`- DAS28-CRP ${vb > va + 0.3 ? 'rose' : vb < va - 0.3 ? 'fell' : 'was stable'} from ${va} on ${fmtDate(a.date)} ${ref(a, 'DAS28-CRP')} to ${vb} on ${fmtDate(b.date)} ${ref(b, 'DAS28-CRP')}.`);
  } else if (das.length) lines.push(`- Latest DAS28-CRP ${das[0]!.value} on ${fmtDate(das[0]!.date)} ${ref(das[0]!, 'DAS28-CRP')}.`);
  const haq = obs('HAQ-DI').at(-1);
  if (haq) lines.push(`- Latest HAQ-DI ${haq.value} on ${fmtDate(haq.date)} ${ref(haq, 'HAQ-DI')}.`);
  const pros = sources.filter((s) => s.kind === 'questionnaire');
  if (pros.length) lines.push(`- ${pros.length} patient-reported submission${pros.length === 1 ? '' : 's'} since the last visit, latest ${fmtDate(pros.at(-1)!.date)} ${ref(pros.at(-1)!, 'patient portal')}.`);
  if (lastVisit) lines.push(`- Last visit on ${fmtDate(lastVisit)}.`);
  lines.push('', '### Treatment and safety');
  const now = Date.now();
  const current = sources.filter((s) => s.kind === 'medication' && /\(ongoing\)/.test(s.text));
  for (const m of current) lines.push(`- ${m.label.split(',')[0]} ${ref(m, 'regimen')} ${m.text.match(/since [\d-]+/)?.[0] ?? ''}.`.replace(' .', '.'));
  const changed = sources.filter((s) => s.kind === 'medication' && !/\(ongoing\)/.test(s.text) && now - new Date(s.date).getTime() < 365 * 86_400_000);
  if (changed.length) lines.push(`- ${changed.length} regimen change${changed.length === 1 ? '' : 's'} in the last 12 months ${changed.slice(-3).map((c) => ref(c, c.label.split(',')[0]!)).join(', ')}.`);
  for (const code of ['CBC', 'ALT', 'CREATININE']) { const l = obs(code).at(-1); if (l) lines.push(`- Latest ${codeLabel(code)} ${l.text.replace(/ on [\d-]+.*$/, '').replace(codeLabel(code) + ' ', '')} on ${fmtDate(l.date)} ${ref(l, codeLabel(code))}.`); }
  lines.push('', '### For review');
  const flags = sources.filter((s) => s.kind === 'flag');
  for (const f of flags) lines.push(`- ${f.label.replace(/^R\d+ /, '')}: ${f.text.split(': ').slice(1).join(': ').split(' Citation')[0]} ${ref(f, f.label.split(' ')[0]!)}`);
  for (const c of sources.filter((s) => s.kind === 'fact').slice(0, 2)) lines.push(`- Note and record disagree: ${c.text} ${ref(c, 'note')}`);
  if (!flags.length) lines.push('- No open flags.');
  return lines.join('\n');
}

/** Generate, verify and store a brief. Returns its id. */
export async function generatePreVisitSummary(patientId: string, userId: string | null): Promise<string> {
  const p = await loadPatientSnapshot(patientId);
  if (!p) throw new Error(`patient ${patientId} not found`);
  const [flags, conflicts, questionnaires] = await Promise.all([
    prisma.clinicalFlag.findMany({ where: { patientId: p.id, status: { in: ['OPEN', 'ACKNOWLEDGED', 'SNOOZED'] }, severity: { not: 'INFO' } }, orderBy: [{ severity: 'desc' }] }),
    prisma.extractedFact.findMany({ where: { patientId: p.id, conflictStatus: 'CONFLICT' }, orderBy: { createdAt: 'desc' }, take: 4, include: { note: { select: { authoredAt: true } } } }),
    prisma.questionnaireResponse.findMany({ where: { patientId: p.id }, orderBy: { submittedAt: 'desc' }, take: 5 }),
  ]);
  const lastVisit = [...p.encounters].reverse().find((e) => new Date(e.occurredAt) < new Date())?.occurredAt ?? null;
  const sources: Source[] = [
    ...patientSources(p),
    ...flags.map(flagSource),
    ...conflicts.map((c) => ({ id: c.id, url: `/patients/${p.id}#e-${c.noteId}`, label: `Note ${c.note.authoredAt.toISOString().slice(0, 10)}`, text: `${c.conflictDetail} Quote: "${c.sourceQuote}".`, date: c.note.authoredAt.toISOString(), kind: 'fact' as const })),
    ...questionnaires.filter((q) => !lastVisit || q.submittedAt > new Date(lastVisit)).map((q) => ({ id: q.id, url: `/patients/${p.id}#e-${q.id}`, label: `Patient portal ${q.kind} ${q.submittedAt.toISOString().slice(0, 10)}`, text: `Patient-reported ${q.kind.replace('_', ' ')} on ${q.submittedAt.toISOString().slice(0, 10)}: ${JSON.stringify(q.scores)}${q.note ? `. Patient wrote: "${q.note}"` : ''}.`, date: q.submittedAt.toISOString(), kind: 'questionnaire' as const })),
  ];
  const cites = new Citations();
  const byRef = new Map<string, Source>();
  for (const s of sources) byRef.set(cites.ref(s.url, s.label), s);
  const patientLabel = `${p.syntheticId} (${p.sex}, born ${p.birthDate.slice(0, 4)}, RA since ${p.diagnosisDate.slice(0, 4)})`;
  const subjectRef = `patient:${p.id}`;

  let markdown = '';
  let model = 'deterministic-template';
  let promptVersion = 'template-v2';
  const live = (await getSetting<boolean>('llm.enabled')) && !(await getSetting<boolean>('llm.cacheOnly'));
  if (live) {
    try {
      const pr = await versionedPrompt('clinical.summary', { patient: patientLabel, since: lastVisit ? `on ${lastVisit.slice(0, 10)}` : 'not recorded' });
      const context = [...byRef.entries()].map(([r, s]) => `${r} · ${s.label}\n  ${s.text}`).join('\n');
      const r = await writeText(pr.text, `Today is ${new Date().toISOString().slice(0, 10)}.\n\nSOURCES\n${context}`, 'summary', 'summary', 6000, { meta: { promptKey: pr.key, promptVersion: pr.version, subjectRef } });
      markdown = r.text;
      model = r.model;
      promptVersion = pr.version;
    } catch (e) {
      log.warn({ patient: p.id, err: (e as Error).message }, 'summary model unavailable; deterministic brief');
    }
  }
  if (!markdown) markdown = deterministicBrief(p, sources, cites, lastVisit);

  // Verification
  const claims = splitClaims(markdown);
  const dropped: { text: string; reason: string }[] = [];
  const keep = new Set<number>();
  let verdicts = new Map<number, { ok: boolean; reason: string }>();
  if (model !== 'deterministic-template' && (await getSetting<boolean>('summary.verify'))) {
    try { verdicts = await verifyClaims(claims, byRef, subjectRef); } catch (e) { if (!(e instanceof LLMError)) throw e; log.warn({ err: (e as Error).message }, 'verifier unavailable; citation and guardrail checks only'); }
  }
  for (const c of claims) {
    const known = c.refs.filter((r) => byRef.has(r));
    if (!known.length && !/^last visit on|^no open flags/i.test(c.text)) { dropped.push({ text: c.text, reason: 'No source cited.' }); continue; }
    if (isInstruction(c.text)) { dropped.push({ text: c.text, reason: 'Phrased as a treatment instruction.' }); continue; }
    const v = verdicts.get(c.index);
    if (v && !v.ok) { dropped.push({ text: c.text, reason: v.reason }); continue; }
    keep.add(c.index);
  }
  // Rebuild the Markdown from kept claims, under their headings.
  const sections = [...new Set(claims.map((c) => c.section))];
  const rebuilt = sections.map((s) => {
    const items = claims.filter((c) => c.section === s && keep.has(c.index));
    return items.length ? `${s ? `### ${s}\n` : ''}${items.map((c) => `- ${c.text}`).join('\n')}` : '';
  }).filter(Boolean).join('\n\n');
  const resolved = cites.resolve(rebuilt).markdown;
  const used = [...new Set(claims.filter((c) => keep.has(c.index)).flatMap((c) => c.refs))].filter((r) => byRef.has(r));
  const row = await prisma.preVisitSummary.create({
    data: {
      patientId: p.id, markdown: resolved, claimsTotal: claims.length, claimsLinked: keep.size, claimsDropped: dropped.length, droppedClaims: dropped as unknown as Prisma.InputJsonValue,
      sources: used.map((r) => { const s = byRef.get(r)!; return { ref: r, label: s.label, url: s.url, kind: s.kind }; }) as unknown as Prisma.InputJsonValue,
      model, promptVersion, guardrailPassed: !dropped.some((d) => d.reason.includes('instruction')), createdById: userId,
    },
  });
  await audit(userId, 'summary.generate', `patient:${p.id}`, { summaryId: row.id, model, promptVersion, claims: claims.length, kept: keep.size, dropped: dropped.length });
  return row.id;
}
