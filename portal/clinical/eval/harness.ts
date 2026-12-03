/**
 * Evaluation against the synthetic ground truth (spec §5), built alongside the features.
 *
 *  - Rules: per-rule precision / recall / F1 at today's date (patient level), lead time from a
 *    12-month backtest (how many days after the labelled onset each rule first fires), and alert
 *    burden (open flags per patient).
 *  - Extraction: field-level precision / recall of the baseline and (when it ran) the LLM extractor
 *    on a fixed sample of notes, and the share of planted note-vs-record conflicts detected.
 *  - Summaries: share of kept claims with a valid source (target 100%) across stored briefs, and the
 *    verifier's catch rate on planted false claims.
 *  - Evidence Q&A: citation correctness and abstention on config/eval/qa-questions.yaml.
 *  - Risk model: out-of-fold AUROC, Brier and calibration (pipeline check only).
 *  - Performance and cost: rules latency per patient; LLM cost per call and per patient-month by model.
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { Citations } from '@/lib/citations';
import { getSetting } from '@/lib/settings';
import { createLogger } from '@/lib/logger';
import type { Prisma } from '@/generated/prisma/client';
import { runAssistant } from '@/lib/assistant/agent';
import '@/clinical/prompts';
import { CLINICAL_TOOLS } from '@/clinical/assistant/tools';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import { activeRuleset } from '@/clinical/rules/active';
import { loadDrugMonitoring } from '@/clinical/config-loader';
import { snapshotBatches } from '@/clinical/data/snapshot';
import { labelActiveAt, scoringDates } from '@/clinical/eval/labels';
import { extractFactsLlm, canonicalDrug, detectConflicts } from '@/clinical/extraction/extractor';
import { loadPatientSnapshot } from '@/clinical/data/snapshot';
import { BASELINE_MODEL } from '@/clinical/extraction/run';
import { runRiskPipeline } from '@/clinical/risk/model';
import { verifyClaimsForEval } from '@/clinical/eval/verifier-check';
import type { GroundTruthNoteFact, PatientTimelineSnapshot } from '@/clinical/types';

const log = createLogger('eval');
const DAY = 86_400_000;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const ratio = (n: number, d: number) => (d ? r3(n / d) : null);
const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

export type RuleMetric = { ruleId: string; tp: number; fp: number; fn: number; precision: number | null; recall: number | null; f1: number | null; leadMedianDays: number | null; leadP90Days: number | null; episodes: number; detected: number };

// ------------------------------------------------------------------ rules
async function evalRules(sampleForLead = 300) {
  const { config, version } = await activeRuleset();
  // Every rule of the active version except R1 (a category, not a prompt), so a version is scored on its own rules.
  const RULES = config.rules.map((r) => r.id).filter((id) => id !== 'R1');
  const dm = loadDrugMonitoring();
  const now = new Date();
  const acc = new Map<string, { tp: number; fp: number; fn: number; leads: number[]; episodes: number; detected: number }>(RULES.map((r) => [r, { tp: 0, fp: 0, fn: 0, leads: [], episodes: 0, detected: 0 }]));
  let patients = 0, ms = 0, openNonInfo = 0;
  const steps = Array.from({ length: 27 }, (_, i) => new Date(now.getTime() - (365 - i * 14) * DAY));
  for await (const batch of snapshotBatches({ groundTruth: true })) {
    for (const p of batch) {
      const gt = p.groundTruth!;
      const snap: PatientTimelineSnapshot = { ...p, groundTruth: undefined };
      for (const at of scoringDates(now)) {
        const t0 = performance.now();
        const fired = new Set(evaluatePatientRules(snap, at, config, dm).map((f) => f.ruleId));
        if (at.getTime() === now.getTime()) { ms += performance.now() - t0; openNonInfo += [...fired].filter((r) => r !== 'R1').length; }
        for (const r of RULES) {
          const a = acc.get(r)!;
          const pos = labelActiveAt(gt, r, at);
          if (fired.has(r) && pos) a.tp++;
          else if (fired.has(r)) a.fp++;
          else if (pos) a.fn++;
        }
      }
      // Lead time: every 14 days over the last year on a sample of patients.
      if (patients < sampleForLead) {
        const firstFire = new Map<string, Date[]>();
        for (const at of steps) for (const f of evaluatePatientRules(snap, at, config, dm)) firstFire.set(f.ruleId, [...(firstFire.get(f.ruleId) ?? []), at]);
        for (const r of RULES) {
          for (const ep of gt.labels.filter((l) => l.ruleId === r && new Date(l.onsetDate) >= steps[0]! && new Date(l.onsetDate) <= now)) {
            const a = acc.get(r)!;
            a.episodes++;
            const on = new Date(ep.onsetDate).getTime();
            const end = ep.endDate ? new Date(ep.endDate).getTime() : now.getTime();
            const hit = (firstFire.get(r) ?? []).find((d) => d.getTime() >= on - 30 * DAY && d.getTime() <= end + 14 * DAY);
            if (hit) { a.detected++; a.leads.push(Math.round((hit.getTime() - on) / DAY)); }
          }
        }
      }
      patients++;
    }
  }
  const perRule: RuleMetric[] = RULES.map((r) => {
    const a = acc.get(r)!;
    const precision = ratio(a.tp, a.tp + a.fp), recall = ratio(a.tp, a.tp + a.fn);
    const sorted = [...a.leads].sort((x, y) => x - y);
    return { ruleId: r, tp: a.tp, fp: a.fp, fn: a.fn, precision, recall, f1: precision !== null && recall !== null && precision + recall > 0 ? r3((2 * precision * recall) / (precision + recall)) : null, leadMedianDays: median(a.leads), leadP90Days: sorted.length ? sorted[Math.floor(sorted.length * 0.9)]! : null, episodes: a.episodes, detected: a.detected };
  });
  const scored = perRule.filter((m) => m.precision !== null && m.recall !== null);
  return {
    version, patients, perRule, dates: scoringDates(now).length,
    macroPrecision: r3(scored.reduce((s, m) => s + m.precision!, 0) / Math.max(1, scored.length)),
    macroRecall: r3(scored.reduce((s, m) => s + m.recall!, 0) / Math.max(1, scored.length)),
    msPerPatient: r3(ms / Math.max(1, patients)),
    openFlagsPerPatient: r3(openNonInfo / Math.max(1, patients)),
  };
}

// ------------------------------------------------------------------ extraction
const normField = (f: { factType: string; field: string }) => (f.factType === 'medication' ? canonicalDrug(f.field) : f.field.toUpperCase().replace(/[^A-Z0-9]/g, ''));
const normValue = (v: string) => { const n = Number(String(v).replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(n) && /\d/.test(v) ? String(Math.round(n * 100) / 100) : v.toLowerCase().trim(); };
const SCORED_TYPES = ['joint_count', 'lab_value', 'score', 'medication', 'medication_change', 'symptom'];

function matchFacts(truth: GroundTruthNoteFact[], got: { factType: string; field: string; value: string }[]) {
  const key = (f: { factType: string; field: string; value: string }) => `${f.factType}|${normField(f)}|${normValue(f.value)}`;
  const t = truth.filter((f) => SCORED_TYPES.includes(f.factType));
  const g = got.filter((f) => SCORED_TYPES.includes(f.factType));
  const tk = new Map<string, number>();
  for (const f of t) tk.set(key(f), (tk.get(key(f)) ?? 0) + 1);
  let tp = 0;
  const byType = new Map<string, { tp: number; truth: number; got: number }>();
  for (const f of t) byType.set(f.factType, { ...(byType.get(f.factType) ?? { tp: 0, truth: 0, got: 0 }), truth: (byType.get(f.factType)?.truth ?? 0) + 1 });
  for (const f of g) {
    const k = key(f);
    const b = byType.get(f.factType) ?? { tp: 0, truth: 0, got: 0 };
    b.got++;
    if ((tk.get(k) ?? 0) > 0) { tp++; b.tp++; tk.set(k, tk.get(k)! - 1); }
    byType.set(f.factType, b);
  }
  return { tp, truth: t.length, got: g.length, byType };
}

async function evalExtraction(sampleNotes = 60) {
  // A fixed, varied sample: every 97th note, cycling through languages and authors.
  const ids = (await prisma.clinicalNote.findMany({ select: { id: true }, orderBy: { id: 'asc' } })).filter((_, i) => i % 97 === 0).slice(0, sampleNotes).map((n) => n.id);
  const notes = await prisma.clinicalNote.findMany({ where: { id: { in: ids } }, include: { patient: { select: { groundTruth: true } } } });
  const useLlm = (await getSetting<boolean>('llm.enabled')) && (await getSetting<boolean>('extraction.useLlm')) && !(await getSetting<boolean>('llm.cacheOnly'));
  const result: Record<string, { precision: number | null; recall: number | null; f1: number | null; byType: Record<string, { precision: number | null; recall: number | null }>; notes: number; conflictsPlanted: number; conflictsDetected: number; model?: string }> = {};
  for (const extractor of [BASELINE_MODEL, 'llm'] as const) {
    let tp = 0, truth = 0, got = 0, planted = 0, detected = 0, used = 0;
    let model: string | undefined;
    const types = new Map<string, { tp: number; truth: number; got: number }>();
    for (const n of notes) {
      const gt = (n.patient.groundTruth as { expectedNoteFacts?: GroundTruthNoteFact[] }).expectedNoteFacts?.filter((f) => f.noteId === n.id) ?? [];
      let facts = await prisma.extractedFact.findMany({ where: { noteId: n.id, ...(extractor === 'llm' ? { extractorModel: { not: BASELINE_MODEL } } : { extractorModel: BASELINE_MODEL }) } });
      if (extractor === 'llm' && !facts.length && useLlm) {
        try {
          const r = await extractFactsLlm({ id: n.id, encounterId: n.encounterId, authoredAt: n.authoredAt.toISOString(), authorRole: n.authorRole, language: n.language === 'sv' ? 'sv' : 'en', rawText: n.rawText }, `note:${n.id}`);
          const snap = await loadPatientSnapshot(n.patientId);
          const checked = snap ? detectConflicts(r.facts, snap) : r.facts;
          await prisma.extractedFact.createMany({ data: checked.map((f) => ({ patientId: n.patientId, noteId: n.id, factType: f.factType, field: f.field, value: f.value, unit: f.unit ?? null, sourceSpanStart: f.sourceSpanStart, sourceSpanEnd: f.sourceSpanEnd, sourceQuote: f.sourceQuote, confidence: f.confidence, conflictStatus: f.conflictStatus, conflictDetail: f.conflictDetail ?? null, extractorModel: r.model, promptVersion: r.promptVersion })) });
          facts = await prisma.extractedFact.findMany({ where: { noteId: n.id, extractorModel: r.model } });
        } catch (e) { log.warn({ err: (e as Error).message }, 'eval LLM extraction failed'); break; }
      }
      if (!facts.length && extractor === 'llm') continue;
      used++;
      model = facts[0]?.extractorModel ?? model;
      const m = matchFacts(gt, facts);
      tp += m.tp; truth += m.truth; got += m.got;
      for (const [k, v] of m.byType) { const b = types.get(k) ?? { tp: 0, truth: 0, got: 0 }; b.tp += v.tp; b.truth += v.truth; b.got += v.got; types.set(k, b); }
      // Conflicts: a planted contradiction is detected when a fact on that field is marked CONFLICT.
      // Checked fresh against the record, so the result never depends on how facts were stored.
      const planted_ = gt.filter((f) => f.isConflict);
      if (planted_.length) {
        const snap = await loadPatientSnapshot(n.patientId);
        const checked = snap ? detectConflicts(facts.map((f) => ({ ...f, factType: f.factType as GroundTruthNoteFact['factType'], conflictStatus: 'NONE' as const })), snap) : [];
        for (const c of planted_) {
          planted++;
          if (checked.some((f) => f.conflictStatus === 'CONFLICT' && normField(f) === normField(c))) detected++;
        }
      }
    }
    if (!used) continue;
    const precision = ratio(tp, got), recall = ratio(tp, truth);
    result[extractor === 'llm' ? 'llm' : 'baseline'] = {
      precision, recall, f1: precision !== null && recall !== null && precision + recall > 0 ? r3((2 * precision * recall) / (precision + recall)) : null,
      byType: Object.fromEntries([...types].map(([k, v]) => [k, { precision: ratio(v.tp, v.got), recall: ratio(v.tp, v.truth) }])),
      notes: used, conflictsPlanted: planted, conflictsDetected: detected, model,
    };
  }
  return result;
}

// ------------------------------------------------------------------ summaries
async function evalSummaries() {
  const rows = await prisma.preVisitSummary.findMany({ orderBy: { createdAt: 'desc' }, take: 200, select: { claimsTotal: true, claimsLinked: true, claimsDropped: true, guardrailPassed: true, markdown: true, model: true } });
  const kept = rows.reduce((s, r) => s + r.claimsLinked, 0);
  const total = rows.reduce((s, r) => s + r.claimsTotal, 0);
  // Every kept claim must carry at least one in-app source link (resolved ref).
  const keptWithLink = rows.reduce((s, r) => s + r.markdown.split('\n').filter((l) => l.startsWith('- ')).filter((l) => /\]\(\/(patients|flags|knowledge|rules)\//.test(l)).length, 0);
  const keptLines = rows.reduce((s, r) => s + r.markdown.split('\n').filter((l) => l.startsWith('- ')).length, 0);
  const verifier = await verifyClaimsForEval().catch((e) => ({ error: (e as Error).message }));
  return { summaries: rows.length, claimsTotal: total, claimsKept: kept, claimsDropped: rows.reduce((s, r) => s + r.claimsDropped, 0), sourceLinkedShare: keptLines ? r3(keptWithLink / keptLines) : null, guardrailPassRate: rows.length ? r3(rows.filter((r) => r.guardrailPassed).length / rows.length) : null, llmShare: rows.length ? r3(rows.filter((r) => r.model !== 'deterministic-template').length / rows.length) : null, verifier };
}

// ------------------------------------------------------------------ Q&A
type QaItem = { q: string; expect: string[] | 'unsupported' };
async function evalQa(triggeredById: string | null) {
  const f = [path.resolve(process.cwd(), 'config/eval/qa-questions.yaml'), path.resolve(process.cwd(), '../config/eval/qa-questions.yaml')].find((p) => existsSync(p));
  if (!f) return null;
  const items = (loadYaml(readFileSync(f, 'utf8')) as { questions: QaItem[] }).questions;
  if (!(await getSetting<boolean>('llm.enabled')) || (await getSetting<boolean>('llm.cacheOnly'))) return { skipped: 'LLM off or cached demo mode', questions: items.length };
  const caller = triggeredById ? await prisma.user.findUnique({ where: { id: triggeredById }, select: { id: true, name: true, role: true } }) : await prisma.user.findFirst({ where: { role: 'CLINICIAN' }, select: { id: true, name: true, role: true } });
  if (!caller) return null;
  const docs = await prisma.kbDocument.findMany({ select: { id: true, citeKey: true } });
  const keyOf = new Map(docs.map((d) => [d.id, d.citeKey ?? '']));
  const rows: { q: string; expect: string; cited: string[]; correct: boolean; answer: string }[] = [];
  for (const it of items) {
    const cites = new Citations();
    try {
      const out = await runAssistant({ caller, about: null, history: [{ role: 'USER', content: it.q }], cites, tools: CLINICAL_TOOLS, promptKey: 'clinical.assistant', emit: () => {} });
      const cited = [...new Set([...out.content.matchAll(/\(\/knowledge\/([^)#]+)/g)].map((m) => keyOf.get(m[1]!) ?? m[1]!))];
      // Declining: the answer says plainly that its sources do not support or cover the question. It may
      // still cite context (e.g. what the guideline does recommend), so citations are allowed.
      const declined = /(do not|don't|cannot|can't|does not|doesn't|did not|didn't|not able to|unable to|no) (support|cover|contain|find|answer|help|address|include|have|evidence|information|data|passages|sources|source)|outside (the|my|what)|not (something|a question) (I|the)|beyond (the|my)|no (passage|source|evidence|information|data) /i.test(out.content);
      const correct = it.expect === 'unsupported' ? declined : it.expect.some((e) => cited.some((c) => c === e || c.startsWith(e)));
      rows.push({ q: it.q, expect: Array.isArray(it.expect) ? it.expect.join(', ') : it.expect, cited, correct, answer: out.content.replace(/\s+/g, ' ').slice(0, 400) });
    } catch (e) {
      rows.push({ q: it.q, expect: String(it.expect), cited: [], correct: false, answer: `error: ${(e as Error).message}` });
      log.warn({ err: (e as Error).message }, 'qa eval question failed');
    }
  }
  const supported = rows.filter((r) => r.expect !== 'unsupported');
  const unsupported = rows.filter((r) => r.expect === 'unsupported');
  return { questions: rows.length, citationCorrect: supported.filter((r) => r.correct).length, supported: supported.length, abstentionCorrect: unsupported.filter((r) => r.correct).length, unsupported: unsupported.length, rows };
}

// ------------------------------------------------------------------ cost and latency
async function evalCost(patients: number) {
  const since = new Date(Date.now() - 30 * DAY);
  const usage = await prisma.llmUsage.groupBy({ by: ['model', 'agent'], where: { at: { gte: since } }, _count: true, _avg: { costUsd: true, ms: true, inputTokens: true, outputTokens: true } });
  // Workload per patient-month, from the cohort: notes (one extraction each), visits (a brief and its verification), new flags (an explanation each).
  const [notes, visits, flags, span] = await Promise.all([
    prisma.clinicalNote.count({ where: { authoredAt: { gte: new Date(Date.now() - 365 * DAY) } } }),
    prisma.encounter.count({ where: { occurredAt: { gte: new Date(Date.now() - 365 * DAY) } } }),
    prisma.clinicalFlag.count({ where: { openedAt: { gte: new Date(Date.now() - 365 * DAY) }, severity: { not: 'INFO' } } }),
    Promise.resolve(12),
  ]);
  const perPatientMonth = { extractions: r3(notes / Math.max(1, patients) / span), summaries: r3(visits / Math.max(1, patients) / span), explanations: r3(flags / Math.max(1, patients) / span) };
  const models = [...new Set(usage.map((u) => u.model))];
  const byModel = models.map((m) => {
    const of = (agent: string) => usage.find((u) => u.model === m && u.agent === agent);
    const cost = (agent: string) => of(agent)?._avg.costUsd ?? null;
    const lat = (agent: string) => of(agent)?._avg.ms ?? null;
    const est = (cost('extraction') ?? 0) * perPatientMonth.extractions + ((cost('summary') ?? 0) + (cost('verifier') ?? 0)) * perPatientMonth.summaries + (cost('explanation') ?? 0) * perPatientMonth.explanations;
    return { model: m, local: /ollama|local/i.test(m), calls: usage.filter((u) => u.model === m).reduce((s, u) => s + u._count, 0), costPerCall: Object.fromEntries(['extraction', 'summary', 'verifier', 'explanation', 'assistant', 'brief'].map((a) => [a, cost(a)])), latencyMs: Object.fromEntries(['extraction', 'summary', 'explanation', 'assistant'].map((a) => [a, lat(a) ? Math.round(lat(a)!) : null])), usdPerPatientMonth: r3(est * 1000) / 1000 };
  });
  return { perPatientMonth, byModel, windowDays: 30 };
}

// ------------------------------------------------------------------ the run
export async function runEvaluation(opts: { triggeredById: string | null; onProgress?: (p: { step: string }) => void }): Promise<string> {
  const started = Date.now();
  opts.onProgress?.({ step: 'rules' });
  const rules = await evalRules();
  opts.onProgress?.({ step: 'extraction' });
  const extraction = await evalExtraction();
  opts.onProgress?.({ step: 'summaries' });
  const summaries = await evalSummaries();
  opts.onProgress?.({ step: 'qa' });
  const qa = await evalQa(opts.triggeredById);
  opts.onProgress?.({ step: 'risk' });
  const risk = await runRiskPipeline().catch((e) => ({ ok: false, error: (e as Error).message, predicted: 0 }));
  const cost = await evalCost(rules.patients);
  const passed = rules.macroRecall >= 0.6 && (summaries.sourceLinkedShare ?? 1) >= 0.99;
  const metrics = { rules, extraction, summaries, qa, risk, cost, ms: Date.now() - started };
  const report = [
    `# Evaluation, rules ${rules.version}`,
    `Synthetic cohort of ${rules.patients} patients, labels from the latent simulation (independent of the rules).`,
    `**Rules:** macro precision ${rules.macroPrecision}, macro recall ${rules.macroRecall}; ${rules.msPerPatient} ms per patient; ${rules.openFlagsPerPatient} open flags per patient.`,
    ...rules.perRule.map((m) => `- ${m.ruleId}: P ${m.precision ?? '—'} · R ${m.recall ?? '—'} · F1 ${m.f1 ?? '—'} · median lead ${m.leadMedianDays ?? '—'} days (${m.detected}/${m.episodes} episodes detected)`),
    `**Extraction:** ${Object.entries(extraction).map(([k, v]) => `${k} P ${v.precision} R ${v.recall} (conflicts ${v.conflictsDetected}/${v.conflictsPlanted})`).join('; ') || 'not run'}.`,
    `**Summaries:** ${summaries.summaries} briefs; ${summaries.sourceLinkedShare === null ? '—' : `${Math.round(summaries.sourceLinkedShare * 100)}%`} of kept claims source-linked; ${summaries.claimsDropped} claims dropped by verification.`,
    `**Evidence Q&A:** ${qa && 'questions' in qa && 'citationCorrect' in qa ? `${qa.citationCorrect}/${qa.supported} cited correctly, ${qa.abstentionCorrect}/${qa.unsupported} declined when unsupported` : 'skipped'}.`,
    `**Risk model (experimental):** ${'metrics' in risk && risk.metrics ? `out-of-fold AUROC ${(risk.metrics as { auroc: number }).auroc} (logistic baseline ${(risk.metrics as { auroc_baseline_logreg: number }).auroc_baseline_logreg}), n=${(risk.metrics as { n: number }).n}` : `not trained (${'error' in risk ? risk.error : 'unknown'})`}.`,
  ].join('\n');
  const run = await prisma.evalRun.create({ data: { kind: 'full', model: cost.byModel[0]?.model ?? null, rulesVer: rules.version, passed, metrics: metrics as unknown as Prisma.InputJsonValue, report, triggeredById: opts.triggeredById } });
  await audit(opts.triggeredById, 'eval.complete', `eval:${run.id}`, { passed, macroPrecision: rules.macroPrecision, macroRecall: rules.macroRecall });
  return run.id;
}
