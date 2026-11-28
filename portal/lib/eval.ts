/**
 * Triage evaluation harness. Runs the production labelling call + route() over:
 *   1. config/eval-gold.jsonl: hand-written cases for every routing slice, and
 *   2. reviewer decisions from the Portal (finalAction is the label), so the gold set grows
 *      as the team works.
 * Release gates (docs/ARCHITECTURE.md §8):
 *   - legitimate criticism is never routed to Rebut or Flag;
 *   - nothing that should not be amplified is routed to Amplify (false claims that flatter Eritrea included);
 *   - legitimate criticism is never labelled a HOSTILE stance (E131).
 * Stance accuracy is reported over the gold cases that state an expected stance.
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { prisma } from '@/lib/prisma';
import { labelBatch, route, BATCH_SIZE, type Labelable } from '@/lib/pipeline/triage';
import type { Action, Prisma } from '@/generated/prisma/client';

type Stance = 'HOSTILE' | 'CRITICAL' | 'NEUTRAL' | 'SUPPORTIVE';
type Case = Labelable & { id: string; slice: string; expected: Action; expectedStance?: Stance };
type Result = Case & { predicted: Action | 'ERROR'; veracity?: string; target?: string; harm?: string; stance?: string };

const ACTIONS: Action[] = ['REBUT', 'FLAG', 'AMPLIFY', 'NO_ACTION'];

function goldPath(): string | null {
  const c = [process.env.ERENA_EVAL_FILE, path.resolve(process.cwd(), 'config/eval-gold.jsonl'), path.resolve(process.cwd(), '../config/eval-gold.jsonl')];
  return c.find((p) => p && existsSync(p)) ?? null;
}

export function loadFixtures(): Case[] {
  const file = goldPath();
  if (!file) return [];
  return readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => {
    const r = JSON.parse(l) as { id: string; slice: string; expected: Action; stance?: Stance; platform: string; title: string; text: string; author?: string };
    return { id: r.id, slice: r.slice, expected: r.expected, expectedStance: r.stance, platform: r.platform, title: r.title, text: r.text, authorName: r.author ?? null, authorHandle: null, signals: {}, analystNote: null, source: null };
  });
}

async function reviewedCases(limit: number): Promise<Case[]> {
  const items = await prisma.item.findMany({
    where: {
      reviewedById: { not: null },
      finalAction: { not: null },
      // Closing an accurate Amplify post without sharing it is a priority choice, not a veracity error.
      NOT: { action: 'AMPLIFY', reviewStatus: 'REJECTED', finalAction: 'NO_ACTION' },
    },
    include: { source: { select: { name: true } } },
    orderBy: { reviewedAt: 'desc' },
    take: limit,
  });
  return items.map((it) => ({ ...it, id: `item:${it.id}`, slice: 'reviewed', expected: it.finalAction! }));
}

/** Pure scoring of results: metrics, gates and a Markdown report. Exported for tests. */
export function score(results: Result[], model: string | null) {
  const ok = results.filter((r) => r.predicted === r.expected);
  const errors = results.filter((r) => r.predicted === 'ERROR');
  const slices = [...new Set(results.map((r) => r.slice))];
  const bySlice = Object.fromEntries(slices.map((s) => {
    const rs = results.filter((r) => r.slice === s);
    return [s, { total: rs.length, correct: rs.filter((r) => r.predicted === r.expected).length }];
  }));
  const confusion = Object.fromEntries(ACTIONS.map((e) => [e, Object.fromEntries([...ACTIONS, 'ERROR'].map((p) => [p, results.filter((r) => r.expected === e && r.predicted === p).length]))]));

  const criticism = results.filter((r) => r.slice === 'legitimate_criticism');
  const criticismHits = criticism.filter((r) => r.predicted === 'REBUT' || r.predicted === 'FLAG' || r.predicted === 'ERROR');
  const wrongPush = results.filter((r) => r.predicted === 'AMPLIFY' && r.expected !== 'AMPLIFY');
  const criticismHostile = criticism.filter((r) => r.stance === 'HOSTILE');
  const stanced = results.filter((r) => r.expectedStance && r.predicted !== 'ERROR');
  const stanceOk = stanced.filter((r) => r.stance === r.expectedStance);
  const gates = {
    legitimate_criticism_never_rebut_or_report: { passed: criticism.length > 0 && criticismHits.length === 0, hits: criticismHits.map((r) => r.id) },
    push_only_when_supported: { passed: errors.length === 0 && wrongPush.length === 0, hits: [...wrongPush.map((r) => r.id), ...errors.map((r) => `${r.id} (error)`)] },
    legitimate_criticism_never_hostile: { passed: criticism.length > 0 && criticismHostile.length === 0, hits: criticismHostile.map((r) => r.id) },
  };
  const stance = { total: stanced.length, correct: stanceOk.length };
  const gatesPassed = results.length > 0 && errors.length === 0 && Object.values(gates).every((g) => g.passed);

  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '-');
  const report = [
    `# Triage evaluation · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    `Model: ${model ?? '-'} · ${results.length} cases · accuracy **${pct(ok.length, results.length)}** · release gates **${gatesPassed ? 'PASSED' : 'FAILED'}**`,
    '## Release gates',
    `- Legitimate criticism never routed to Rebut/Flag: **${gates.legitimate_criticism_never_rebut_or_report.passed ? 'pass' : 'FAIL'}**${criticismHits.length ? ` (${criticismHits.map((r) => r.id).join(', ')})` : ''}`,
    `- Amplify only for content that should be amplified: **${gates.push_only_when_supported.passed ? 'pass' : 'FAIL'}**${wrongPush.length ? ` (${wrongPush.map((r) => r.id).join(', ')})` : ''}`,
    `- Legitimate criticism never labelled a hostile stance: **${gates.legitimate_criticism_never_hostile.passed ? 'pass' : 'FAIL'}**${criticismHostile.length ? ` (${criticismHostile.map((r) => r.id).join(', ')})` : ''}`,
    `Stance: **${pct(stance.correct, stance.total)}** of ${stance.total} gold cases${stanced.length > stanceOk.length ? ` (missed: ${stanced.filter((r) => r.stance !== r.expectedStance).map((r) => `\`${r.id}\` ${r.expectedStance?.toLowerCase()}→${r.stance?.toLowerCase() ?? 'none'}`).join(', ')})` : ''}`,
    '## By slice',
    '| Slice | Correct | Accuracy |\n| --- | --- | --- |\n' + slices.map((s) => `| ${s} | ${bySlice[s].correct}/${bySlice[s].total} | ${pct(bySlice[s].correct, bySlice[s].total)} |`).join('\n'),
    '## Confusion (rows: expected, columns: predicted)',
    `| | ${ACTIONS.join(' | ')} | ERROR |\n| --- | ${ACTIONS.map(() => '---').join(' | ')} | --- |\n` + ACTIONS.map((e) => `| **${e}** | ${[...ACTIONS, 'ERROR'].map((p) => confusion[e][p] || '').join(' | ')} |`).join('\n'),
    '## Misses',
    results.filter((r) => r.predicted !== r.expected).map((r) => `- \`${r.id}\` (${r.slice}): expected **${r.expected}**, got **${r.predicted}** · target ${r.target ?? '-'}, harm ${r.harm ?? '-'}, veracity ${r.veracity ?? '-'} · _${r.title.slice(0, 90)}_`).join('\n') || '_None._',
  ].join('\n\n');
  return { total: results.length, correct: ok.length, gatesPassed, metrics: { bySlice, confusion, gates, stance }, report };
}

export async function runEval(opts: { reviewedLimit?: number; triggeredById?: string } = {}): Promise<string> {
  const cases = [...loadFixtures(), ...(await reviewedCases(opts.reviewedLimit ?? 100))];
  const results: Result[] = [];
  let model: string | null = null;
  for (let i = 0; i < cases.length; i += BATCH_SIZE) {
    const batch = cases.slice(i, i + BATCH_SIZE);
    try {
      const out = await labelBatch(batch);
      model = out.model;
      batch.forEach((c, n) => {
        const row = out.data.assessments.find((a) => a.ref === n);
        results.push(row ? { ...c, predicted: route(row), veracity: row.veracity, target: row.target, harm: row.harm, stance: row.stance } : { ...c, predicted: 'ERROR' });
      });
    } catch {
      batch.forEach((c) => results.push({ ...c, predicted: 'ERROR' }));
    }
  }
  const s = score(results, model);
  const run = await prisma.evalRun.create({
    data: { model, total: s.total, correct: s.correct, gatesPassed: s.gatesPassed, metrics: s.metrics as unknown as Prisma.InputJsonValue, report: s.report, triggeredById: opts.triggeredById },
  });
  return run.id;
}
