/**
 * "Scan for issues" (E152): keeps the actor registry and the narratives clean without anyone
 * reading hundreds of entries (pattern from savel-core's entity cleanup and AI review).
 *
 * Two layers. Rules are deterministic, free and instant, computed on the page, each with its
 * reason. The AI check runs only when an editor asks: one bounded model call (through LMGuard)
 * over entries nobody has reviewed, for what rules cannot see: the same outlet in two scripts,
 * a person filed as an outlet, a topic label that is not a narrative. The model may only name
 * entries it was shown; anything else is dropped. Nothing changes until an editor acts, and
 * whatever an editor keeps is not flagged again.
 */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { parseJson } from '@/lib/llm';
import { prompt } from '@/lib/prompts';
import { duplicatePairs } from '@/lib/entities';
import { distinctWords, narrativeCuration, titleOf } from '@/lib/narratives';
import { createLogger } from '@/lib/logger';
import type { EntityKind } from '@/generated/prisma/client';

const log = createLogger('scan');

export type Scope = 'actors' | 'narratives';
/** An issue on the page: from the rules (live) or a stored AI finding. `subjects`: for a duplicate, the one to keep first. */
export type Issue = { kind: 'not_actor' | 'duplicate' | 'wrong_kind' | 'not_narrative'; subjects: string[]; reason: string; suggestion?: string | null; source: 'rule' | 'ai'; findingId?: string };

/** Entries an AI run looks at, at most (one model call). */
export const AI_BATCH = 80;
/** One AI run per scope in this window: the button is not a way to spend the budget. */
export const AI_COOLDOWN_MS = 10 * 60_000;

// ------------------------------------------------------------------ rules: actors
const PLACEHOLDER = /^(admin|administrator|editor|editors|staff|user|reporter|correspondent|author|guest|team|desk|news desk|unknown|anonymous|n\/a|none|null)$/i;

/** Why a name does not look like an actor, or null. Exported for tests. */
export function notActorReason(name: string): string | null {
  const n = name.trim();
  if (/^https?:\/\//i.test(n)) return 'a web address, not a name';
  if (/truncated|snippet|\bunknown\b|\bunnamed\b|\banonymous\b/i.test(n)) return 'a placeholder from a cut-off snippet';
  if (PLACEHOLDER.test(n)) return 'a role or placeholder, not a name';
  if (n.length > 70 || n.split(/\s+/).length > 9) return 'reads like a sentence or headline, not a name';
  if (!/\p{L}/u.test(n)) return 'no letters'; // any script: Ge'ez, Arabic and Latin names all count
  return null;
}

// ------------------------------------------------------------------ rules: narratives
const VEHICLE = /(^|-)(edition|editions|issue|issues|newspaper|newspapers|bulletin|episode|episodes|newsletter|broadcast|livestream|podcast|programme|program)(-|$)|(^|-)weekly-(report|review|digest)(-|$)|-daily$/;

/** Why a story key names a publication rather than a narrative, or null. Exported for tests. */
export function notNarrativeReason(key: string): string | null {
  return VEHICLE.test(key) ? 'names a publication (an issue, edition or episode), not what is being said' : null;
}

/** Live rule issues for a scope. */
export async function ruleIssues(scope: Scope): Promise<Issue[]> {
  if (scope === 'actors') {
    const [actors, pairs] = await Promise.all([
      prisma.entity.findMany({ where: { status: { not: 'DISMISSED' }, scanKeptAt: null }, select: { id: true, displayName: true } }),
      duplicatePairs(),
    ]);
    const odd: Issue[] = actors.flatMap((a) => { const r = notActorReason(a.displayName); return r ? [{ kind: 'not_actor' as const, subjects: [a.id], reason: r, source: 'rule' as const }] : []; });
    return [...odd, ...pairs.map((p) => ({ kind: 'duplicate' as const, subjects: [p.a.id, p.b.id], reason: p.reason, source: 'rule' as const }))];
  }
  const [counts, cur, rows] = await Promise.all([
    prisma.item.groupBy({ by: ['storyKey'], where: { storyKey: { not: null } }, _count: true }),
    narrativeCuration(),
    prisma.narrative.findMany({ select: { key: true, scanKeptAt: true, notSameAs: true } }),
  ]);
  const kept = new Set(rows.filter((r) => r.scanKeptAt).map((r) => r.key));
  const apart = new Map(rows.map((r) => [r.key, new Set(r.notSameAs)]));
  const keys = counts.filter((c) => c.storyKey && !cur.hidden.has(c.storyKey) && !cur.mergedInto.has(c.storyKey)).map((c) => ({ key: c.storyKey!, n: c._count }));
  const issues: Issue[] = keys.flatMap(({ key }) => { const r = !kept.has(key) && notNarrativeReason(key); return r ? [{ kind: 'not_narrative' as const, subjects: [key], reason: r, source: 'rule' as const }] : []; });
  // Certain duplicates only: the same words in another order, or the same distinctive words (two
  // or more). Keys that merely share words ("assab-historical-claim", "badme-historical-claim")
  // are different developments: telling those apart is the AI check's job.
  const live = keys.filter(({ key }) => !notNarrativeReason(key)).sort((a, b) => b.n - a.n);
  // Both tests are equalities, so keys are bucketed by what they compare (all words sorted; the
  // distinctive words, when two or more) and only keys sharing a bucket are paired: a scan of
  // thousands of keys stays near linear instead of comparing every pair.
  const reorderedOf = live.map(({ key }) => key.split('-').sort().join('-'));
  const buckets = new Map<string, number[]>();
  live.forEach(({ key }, i) => {
    const d = distinctWords(key);
    for (const sig of [`r:${reorderedOf[i]}`, d.size >= 2 ? `d:${[...d].sort().join('-')}` : null]) if (sig) buckets.set(sig, [...(buckets.get(sig) ?? []), i]);
  });
  const pairs = new Set<number>();
  for (const ix of buckets.values()) for (let x = 0; x < ix.length; x++) for (let y = x + 1; y < ix.length; y++) pairs.add(ix[x] * live.length + ix[y]);
  for (const p of [...pairs].sort((a, b) => a - b)) {
    const [a, b] = [live[Math.floor(p / live.length)], live[p % live.length]];
    if (apart.get(a.key)?.has(b.key) || apart.get(b.key)?.has(a.key)) continue;
    const reordered = reorderedOf[Math.floor(p / live.length)] === reorderedOf[p % live.length];
    issues.push({ kind: 'duplicate', subjects: [a.key, b.key], reason: reordered ? 'the same words in another order' : 'the same distinctive words (only country names or filler differ)', source: 'rule' });
  }
  return issues;
}

/** Open AI findings for a scope, as issues. */
export async function aiIssues(scope: Scope): Promise<Issue[]> {
  const rows = await prisma.scanFinding.findMany({ where: { scope, status: 'OPEN' }, orderBy: { createdAt: 'desc' } });
  return rows.map((f) => ({ kind: f.kind as Issue['kind'], subjects: f.subjects, reason: f.reason, suggestion: f.suggestion, source: 'ai' as const, findingId: f.id }));
}

// ------------------------------------------------------------------ AI check
const ActorAnswer = z.object({
  not_actor: z.array(z.object({ id: z.string(), reason: z.string().max(300) })).default([]),
  wrong_kind: z.array(z.object({ id: z.string(), kind: z.enum(['PERSON', 'ORGANIZATION', 'OUTLET', 'ACCOUNT']), reason: z.string().max(300) })).default([]),
  same: z.array(z.object({ ids: z.array(z.string()).min(2).max(6), reason: z.string().max(300) })).default([]),
});
const NarrativeAnswer = z.object({
  not_narrative: z.array(z.object({ key: z.string(), reason: z.string().max(300) })).default([]),
  same: z.array(z.object({ keys: z.array(z.string()).min(2).max(6), reason: z.string().max(300) })).default([]),
});

/** Run the AI check for a run already created (worker). Never throws: a failure is recorded on the run. */
export async function runAiScan(runId: string): Promise<void> {
  const run = await prisma.scanRun.findUniqueOrThrow({ where: { id: runId } });
  try {
    const result = run.scope === 'actors' ? await scanActors(runId) : await scanNarratives(runId);
    await prisma.scanRun.update({ where: { id: runId }, data: { status: 'DONE', checked: result.checked, found: result.found, model: result.model, finishedAt: new Date() } });
    log.info({ runId, scope: run.scope, ...result }, 'scan done');
  } catch (e) {
    await prisma.scanRun.update({ where: { id: runId }, data: { status: 'FAILED', error: (e as Error).message.slice(0, 500), finishedAt: new Date() } });
    log.warn({ runId, err: (e as Error).message }, 'scan failed');
  }
}

async function openSubjects(scope: Scope): Promise<Set<string>> {
  const rows = await prisma.scanFinding.findMany({ where: { scope, status: 'OPEN' }, select: { subjects: true } });
  return new Set(rows.flatMap((r) => r.subjects));
}

async function scanActors(runId: string) {
  const open = await openSubjects('actors');
  const all = await prisma.entity.findMany({
    where: { status: { not: 'DISMISSED' } },
    select: { id: true, displayName: true, kind: true, status: true, aliases: true, scanKeptAt: true, _count: { select: { items: true } }, items: { select: { title: true, platform: true }, take: 2, orderBy: { occurredAt: 'desc' } } },
  });
  // Unreviewed first: proposals, then the most used; kept and already-flagged ones are not sent.
  const batch = all
    .filter((a) => !a.scanKeptAt && !open.has(a.id))
    .sort((a, b) => Number(a.status === 'CONFIRMED') - Number(b.status === 'CONFIRMED') || b._count.items - a._count.items)
    .slice(0, AI_BATCH);
  if (!batch.length) return { checked: 0, found: 0, model: null };
  const ids = new Set(batch.map((a) => a.id));
  const known = new Set(all.map((a) => a.id));
  const input = batch.map((a) => `${a.id} | ${a.displayName} | ${a.kind.toLowerCase()} | ${a._count.items} posts | e.g. ${a.items.map((i) => `${i.platform}: ${i.title.slice(0, 90)}`).join(' ; ') || '-'}`).join('\n');
  const others = all.filter((a) => !ids.has(a.id)).slice(0, 400).map((a) => `${a.id} | ${a.displayName}`).join('\n');
  const { data, model } = await parseJson(await prompt('scan.actors'), `ACTORS TO CHECK (id | name | kind | posts | examples)\n${input}\n\nOTHER KNOWN ACTORS (id | name), for duplicates only\n${others || '-'}`, ActorAnswer, 'scan-actors', 'analysis', 8000);
  const findings: { kind: string; subjects: string[]; reason: string; suggestion?: string }[] = [];
  for (const f of data.not_actor) if (ids.has(f.id)) findings.push({ kind: 'not_actor', subjects: [f.id], reason: f.reason });
  const byId = new Map(all.map((a) => [a.id, a]));
  for (const f of data.wrong_kind) if (ids.has(f.id) && byId.get(f.id)!.kind !== f.kind) findings.push({ kind: 'wrong_kind', subjects: [f.id], suggestion: f.kind, reason: f.reason });
  for (const g of data.same) {
    const group = [...new Set(g.ids)].filter((id) => known.has(id));
    if (group.length < 2 || !group.some((id) => ids.has(id))) continue;
    // Keep the confirmed, most used one.
    group.sort((a, b) => Number(byId.get(b)!.status === 'CONFIRMED') - Number(byId.get(a)!.status === 'CONFIRMED') || byId.get(b)!._count.items - byId.get(a)!._count.items);
    findings.push({ kind: 'duplicate', subjects: group, reason: g.reason });
  }
  if (findings.length) await prisma.scanFinding.createMany({ data: findings.map((f) => ({ ...f, runId, scope: 'actors' })) });
  return { checked: batch.length, found: findings.length, model };
}

async function scanNarratives(runId: string) {
  const [open, cur, rows] = await Promise.all([openSubjects('narratives'), narrativeCuration(), prisma.narrative.findMany({ where: { scanKeptAt: { not: null } }, select: { key: true } })]);
  const kept = new Set(rows.map((r) => r.key));
  const counts = await prisma.item.groupBy({ by: ['storyKey'], where: { storyKey: { not: null }, occurredAt: { gte: new Date(Date.now() - 56 * 86_400_000) } }, _count: true, orderBy: { _count: { storyKey: 'desc' } } });
  const batch = counts
    .map((c) => ({ key: c.storyKey!, n: c._count }))
    .filter((c) => !cur.hidden.has(c.key) && !cur.mergedInto.has(c.key) && !kept.has(c.key) && !open.has(c.key) && !notNarrativeReason(c.key))
    .slice(0, AI_BATCH);
  if (!batch.length) return { checked: 0, found: 0, model: null };
  const keys = new Set(batch.map((b) => b.key));
  const samples = await prisma.item.findMany({ where: { storyKey: { in: [...keys] } }, select: { storyKey: true, oneLiner: true, title: true }, orderBy: { occurredAt: 'desc' }, take: AI_BATCH * 6 });
  const example = (k: string) => samples.filter((s) => s.storyKey === k).slice(0, 2).map((s) => (s.oneLiner || s.title).slice(0, 120)).join(' ; ');
  const input = batch.map((b) => `${b.key} | ${titleOf(b.key, cur)} | ${b.n} posts | e.g. ${example(b.key) || '-'}`).join('\n');
  const { data, model } = await parseJson(await prompt('scan.narratives'), `NARRATIVES TO CHECK (key | title | posts in 8 weeks | examples)\n${input}`, NarrativeAnswer, 'scan-narratives', 'analysis', 8000);
  const n = new Map(batch.map((b) => [b.key, b.n]));
  const findings: { kind: string; subjects: string[]; reason: string }[] = [];
  for (const f of data.not_narrative) if (keys.has(f.key)) findings.push({ kind: 'not_narrative', subjects: [f.key], reason: f.reason });
  for (const g of data.same) {
    const group = [...new Set(g.keys)].filter((k) => keys.has(k)).sort((a, b) => n.get(b)! - n.get(a)!);
    if (group.length >= 2) findings.push({ kind: 'duplicate', subjects: group, reason: g.reason });
  }
  if (findings.length) await prisma.scanFinding.createMany({ data: findings.map((f) => ({ ...f, runId, scope: 'narratives' })) });
  return { checked: batch.length, found: findings.length, model };
}

/** Kind labels for actor-kind suggestions. */
export const KIND_WORD: Record<EntityKind, string> = { PERSON: 'person', ORGANIZATION: 'organization', OUTLET: 'outlet', ACCOUNT: 'account' };

/** Everything the scan page shows: valid issues (stale AI findings dropped), their subjects' labels and the last AI run. */
export async function scanPageData(scope: Scope) {
  const [rules, ai, run] = await Promise.all([ruleIssues(scope), aiIssues(scope), prisma.scanRun.findFirst({ where: { scope }, orderBy: { createdAt: 'desc' } })]);
  const ids = [...new Set([...rules, ...ai].flatMap((i) => i.subjects))];
  const subjects = new Map<string, { name: string; href: string; meta: string }>();
  let valid: (i: Issue) => boolean;
  if (scope === 'actors') {
    const rows = await prisma.entity.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true, kind: true, status: true, _count: { select: { items: true } } } });
    const live = new Map(rows.filter((r) => r.status !== 'DISMISSED').map((r) => [r.id, r]));
    for (const r of live.values()) subjects.set(r.id, { name: r.displayName, href: `/entities/${r.id}`, meta: `${KIND_WORD[r.kind]} · ${r.status === 'CONFIRMED' ? 'confirmed' : 'proposed'} · ${r._count.items} post${r._count.items === 1 ? '' : 's'}` });
    valid = (i) => i.subjects.every((s) => live.has(s)) && (i.kind !== 'wrong_kind' || live.get(i.subjects[0])!.kind !== i.suggestion);
  } else {
    const [counts, cur] = await Promise.all([prisma.item.groupBy({ by: ['storyKey'], where: { storyKey: { in: ids } }, _count: true }), narrativeCuration()]);
    const n = new Map(counts.map((c) => [c.storyKey!, c._count]));
    for (const k of ids) if (n.has(k) && !cur.hidden.has(k) && !cur.mergedInto.has(k)) subjects.set(k, { name: titleOf(k, cur), href: `/narratives/${k}`, meta: `${n.get(k)} post${n.get(k) === 1 ? '' : 's'}` });
    valid = (i) => i.subjects.every((s) => subjects.has(s));
  }
  // An AI finding that repeats a rule finding adds nothing.
  const ruleKeys = new Set(rules.map((r) => `${r.kind}:${[...r.subjects].sort().join('|')}`));
  const issues = [...rules, ...ai.filter((a) => !ruleKeys.has(`${a.kind}:${[...a.subjects].sort().join('|')}`))].filter(valid);
  return { issues, subjects, run };
}
