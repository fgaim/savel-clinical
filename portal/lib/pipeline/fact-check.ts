/**
 * Agent fact-checks (E128, E196). Rebut items whose claim is not yet shown false are checked by
 * an agent: it weighs knowledge-base passages and current web sources and reaches a verdict with
 * its reasoning. When the evidence is strong (`appliesOnItsOwn`) the verdict takes effect at once:
 * route() re-decides the item's queue and it is marked AI-checked, for an editor to confirm or
 * overturn. Otherwise it is proposed and waits for an editor, as before. Editors' decisions always
 * win: a post an editor moved is never moved back by the agent.
 */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { factCheckSentence } from '@/lib/fact-check-words';
import { parseJson } from '@/lib/llm';
import { Citations } from '@/lib/citations';
import { prompt } from '@/lib/prompts';
import { retrieve, webSearch, passageUrl } from '@/lib/retrieval';
import { getSetting, settingNumber } from '@/lib/settings';
import { enqueueFactCheck } from '@/lib/queue';
import { notify, itemFollowers } from '@/lib/notify';
import { createLogger } from '@/lib/logger';
import type { Action, Confidence, Prisma, Veracity } from '@/generated/prisma/client';
import { route } from '@/lib/pipeline/triage';
import { score } from '@/lib/pipeline/score';
import { proposeDraft } from '@/lib/pipeline/auto-draft';
import { audit } from '@/lib/audit';
import { queueWhere } from '@/lib/queues';
import { decidedSentence } from '@/lib/fact-check-words';

const log = createLogger('fact-check');

/** Agent fact-checks left in the rolling 24 hours (Admin → Configuration → Budget): bounds LLM and search load. */
export async function factChecksLeft(): Promise<number> {
  const budget = (await settingNumber('factcheck.dailyBudget')) ?? 60;
  const recent = await prisma.factCheck.count({ where: { createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
  return Math.max(budget - recent, 0);
}

/** Only claims that are not yet shown either way are checked. */
export function wantsFactCheck(action: Action | null, veracity: Veracity | null): boolean {
  return action === 'REBUT' && veracity === 'UNVERIFIED';
}

/** Queue the agent's check for an item if it needs one and has no open proposal. */
export async function proposeFactCheck(itemId: string, opts: { force?: boolean } = {}): Promise<boolean> {
  const it = await prisma.item.findUnique({
    where: { id: itemId },
    select: { action: true, finalAction: true, veracity: true, factChecks: { where: { status: { in: ['PROPOSED', 'APPLIED', 'ACCEPTED'] } }, select: { id: true } } },
  });
  if (!it || (!opts.force && it.factChecks.length) || !wantsFactCheck(it.finalAction ?? it.action, it.veracity)) return false;
  if (!(await getSetting<boolean>('llm.enabled'))) return false;
  if (!opts.force) {
    if (!(await getSetting<boolean>('factcheck.auto'))) return false;
    if (!(await factChecksLeft())) {
      log.info({ itemId }, 'fact-check budget spent; the hourly sweep checks it later');
      return false;
    }
  }
  await enqueueFactCheck({ itemId });
  return true;
}

/**
 * Hourly: queue a check for every open post in Check the agent has not looked at yet (the budget
 * was spent when it arrived, or a check failed), highest score first, within today's budget. No
 * post waits for a person because of the budget; a person sees only what the agent could not
 * settle (E205).
 */
export async function sweepFactChecks(): Promise<number> {
  if (!(await getSetting<boolean>('llm.enabled')) || !(await getSetting<boolean>('factcheck.auto'))) return 0;
  const left = await factChecksLeft();
  if (!left) return 0;
  const items = await prisma.item.findMany({ where: queueWhere('REBUT', 'checking'), orderBy: { score: 'desc' }, take: left, select: { id: true } });
  for (const it of items) await enqueueFactCheck({ itemId: it.id });
  return items.length;
}

const Verdict = z.object({
  verdict: z.enum(['SUPPORTED', 'REFUTED', 'MISLEADING', 'UNVERIFIED']),
  confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  summary: z.string().min(1).max(600),
  reasoning: z.string().min(1).max(4000),
});

type Evidence = { ref: string; kind: 'kb' | 'web'; title: string; url: string; documentId?: string; published?: string | null; snippet?: string };

export async function runFactCheck(itemId: string): Promise<string | null> {
  const it = await prisma.item.findUniqueOrThrow({ where: { id: itemId }, include: { source: { select: { name: true } } } });
  if (!wantsFactCheck(it.finalAction ?? it.action, it.veracity)) return null;
  const claims = it.claims.filter(Boolean);
  const query = (claims.join(' ') || it.oneLiner || it.title).slice(0, 600);
  // Search engines answer a short claim, not a paragraph: the web gets the main claim alone.
  const webQuery = (claims[0] || it.oneLiner || it.title).slice(0, 200);
  const [passages, web] = await Promise.all([retrieve(query, 6), webSearch(webQuery, { limit: 8, days: 60, exclude: [it.url] })]);

  const cites = new Citations();
  const itemRef = cites.ref(it.url, it.authorName ?? it.source?.name ?? it.platform);
  const evidence: Evidence[] = [
    ...passages.map((p) => {
      const url = passageUrl(p) ?? `/knowledge/${p.documentId}`;
      const title = `${p.citation ?? p.title}${p.page ? `, p. ${p.page}` : ''}`;
      return { ref: cites.ref(url, title), kind: 'kb' as const, title, url, documentId: p.documentId };
    }),
    ...web.map((w) => ({ ref: cites.ref(w.url, w.title || 'web source'), kind: 'web' as const, title: w.title, url: w.url, published: w.published, snippet: w.snippet })),
  ];
  const block = [
    `[${itemRef}] THE ITEM (not evidence) · ${it.platform}${it.authorName ? ` · ${it.authorName}` : ''}\n${it.title}\n${it.text.slice(0, 2500)}`,
    `CLAIMS: ${claims.join(' | ') || '(none extracted; judge the item’s central assertion)'}`,
    'EVIDENCE',
    ...passages.map((p, i) => `[${evidence[i].ref}] knowledge base · ${p.kind} · ${p.citation ?? p.title}${p.page ? ` · p. ${p.page}` : ''}\n${p.text.slice(0, 1500)}`),
    ...web.map((w, i) => `[${evidence[passages.length + i].ref}] web · ${hostOf(w.url)}${w.published ? ` · ${w.published.slice(0, 10)}` : ''} · ${w.title}\n${w.snippet}`),
  ].join('\n\n');

  const { data, model } = await parseJson(await prompt('factcheck.system'), block, Verdict, 'fact-check', 'factcheck', 12000);
  // A verdict needs evidence: with nothing to weigh, the only honest answer is unverified.
  const verdict = evidence.length ? data.verdict : 'UNVERIFIED';
  const fc = await prisma.factCheck.create({
    data: {
      itemId,
      verdict,
      confidence: evidence.length ? data.confidence : 'LOW',
      summary: cites.resolve(data.summary).markdown,
      reasoning: cites.resolve(data.reasoning).markdown,
      evidence: evidence as unknown as Prisma.InputJsonValue,
      model,
    },
  });
  const auto = !it.finalAction && (await getSetting<boolean>('factcheck.autoApply')) && appliesOnItsOwn(verdict, fc.confidence, evidence);
  log.info({ itemId, verdict, confidence: fc.confidence, kb: passages.length, web: web.length, applied: auto }, auto ? 'fact-check applied' : 'fact-check proposed');
  if (auto) {
    await applyFactCheck(fc.id, null);
    return fc.id;
  }

  // Followers always hear; editors hear when the agent reached a verdict they can act on.
  const followers = await itemFollowers(itemId);
  const editors = verdict === 'UNVERIFIED' ? [] : (await prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['EDITOR', 'ADMIN'] } }, select: { id: true } })).map((u) => u.id);
  const message = { type: 'FACT_CHECK_READY' as const, title: `Fact-check: ${factCheckSentence(verdict, fc.confidence)}`, href: `/items/${itemId}#fact-check` };
  const post = (it.oneLiner || it.title).slice(0, 200);
  // Editors decide: they are asked to review the agent's proposal; followers are told what it found.
  const editorSet = new Set(editors);
  await notify(followers.filter((u) => !editorSet.has(u)), { ...message, body: post });
  await notify(editors, { ...message, body: `${post.slice(0, 160)} · Review it on the post.` });
  return fc.id;
}

/**
 * Strong enough to take effect without an editor: a definite verdict, with evidence beyond a single
 * web page. False or misleading needs medium confidence and either the knowledge base or two
 * independent sites; true (which takes a post off the queue) needs medium confidence and two
 * independent sites (the knowledge base alone cannot confirm a recent event). Unverified never
 * applies: the claim stays in Check.
 */
export function appliesOnItsOwn(verdict: Veracity, confidence: Confidence, evidence: { kind: 'kb' | 'web'; url: string }[]): boolean {
  const kb = evidence.some((e) => e.kind === 'kb');
  const sites = new Set(evidence.filter((e) => e.kind === 'web').map((e) => hostOf(e.url))).size;
  if (verdict === 'REFUTED' || verdict === 'MISLEADING') return confidence !== 'LOW' && (kb || sites >= 2);
  // On a post that targets Eritrea, "true" is applied as a statement on record (applyFactCheck).
  if (verdict === 'SUPPORTED') return confidence !== 'LOW' && sites >= 2;
  return false;
}

/** The item's verdict from a fact-check's: "true" on a post that targets Eritrea is a statement on record (E201). */
export function appliedVeracity(verdict: Veracity, target: string | null): Veracity {
  return verdict === 'SUPPORTED' && target === 'ERITREA_TARGETED' ? 'NOT_A_CLAIM' : verdict;
}

/**
 * Make a fact-check's verdict the item's (and its claims'): route() re-decides the queue, the
 * score follows, and the agent drafts if a rebuttal is now due. `by` is the editor who accepted
 * it, or null when the agent applied it on its own (status APPLIED: it stays open to review).
 */
export async function applyFactCheck(id: string, by: { id: string; name: string | null; email: string } | null, note: string | null = null): Promise<void> {
  const fc = await prisma.factCheck.findUniqueOrThrow({
    where: { id },
    include: { item: { include: { claimOccurrences: { select: { claimId: true } }, source: { select: { name: true, tier: true, params: true } }, watchTopic: { select: { tag: true } } } } },
  });
  const it = fc.item;
  // On a post that targets Eritrea, "true" confirms that the statement or accusation was made (claims
  // are often "X stated that…"), not that what it says is true. It is a statement on record: nothing
  // left to check, and answered as rhetoric (route() sends significant rhetoric to Rebut). Its claims
  // are not marked true (E201).
  const veracity = appliedVeracity(fc.verdict, it.target);
  const onRecord = veracity !== fc.verdict;
  const action = route({ relevance: it.relevance ?? 0, significance: it.significance ?? 0, target: it.target ?? 'OTHER', harm: it.harm ?? 'NONE', veracity, topics: it.topics, stance: it.stance }, { comment: !!it.parentUrl });
  const newScore = score(it, it.source, { pick: it.pick, watchTag: it.watchTopic?.tag });
  const now = new Date();
  await prisma.$transaction([
    prisma.factCheck.update({ where: { id }, data: by ? { status: 'ACCEPTED', reviewedById: by.id, reviewedAt: now, reviewNote: note } : { status: 'APPLIED' } }),
    prisma.item.update({
      where: { id: it.id },
      // An editor's acceptance is a decision (finalAction); the agent's is the item's own label, which an editor can still move.
      data: by ? { veracity, action, finalAction: action, reviewStatus: 'ACCEPTED', reviewedById: by.id, reviewedAt: now, score: newScore } : { veracity, action, score: newScore },
    }),
    prisma.claim.updateMany({ where: { id: { in: onRecord ? [] : it.claimOccurrences.map((o) => o.claimId) }, veracitySetById: null }, data: { veracity: fc.verdict, ...(by ? { veracitySetById: by.id } : {}) } }),
  ]);
  await audit(by?.id ?? null, by ? 'factcheck.accept' : 'factcheck.apply', `factcheck:${id}`, { itemId: it.id, verdict: fc.verdict, confidence: fc.confidence, veracity, action, note });
  await proposeDraft(it.id);
  const outcome = onRecord ? 'a statement on record, to answer' : decidedSentence(fc.verdict);
  const title = by ? `${by.name ?? by.email} accepted the fact-check: ${outcome}` : `AI-checked: ${outcome}`;
  await notify(await itemFollowers(it.id), { type: 'FACT_CHECK_READY', title, body: (it.oneLiner || it.title).slice(0, 200), href: `/items/${it.id}#fact-check`, ...(by ? { actorId: by.id } : {}) });
}

/**
 * An editor overturns a verdict the agent applied on its own: the item is unverified again and
 * route() re-decides its queue (it returns to Check).
 */
export async function overturnFactCheck(id: string, by: { id: string }, note: string | null): Promise<string> {
  const fc = await prisma.factCheck.findUniqueOrThrow({ where: { id }, include: { item: true } });
  const it = fc.item;
  const action = route({ relevance: it.relevance ?? 0, significance: it.significance ?? 0, target: it.target ?? 'OTHER', harm: it.harm ?? 'NONE', veracity: 'UNVERIFIED', topics: it.topics, stance: it.stance }, { comment: !!it.parentUrl });
  await prisma.$transaction([
    prisma.factCheck.update({ where: { id }, data: { status: 'REJECTED', reviewedById: by.id, reviewedAt: new Date(), reviewNote: note } }),
    prisma.item.update({ where: { id: it.id }, data: { veracity: 'UNVERIFIED', action } }),
  ]);
  await audit(by.id, 'factcheck.overturn', `factcheck:${id}`, { itemId: it.id, verdict: fc.verdict, note });
  return it.id;
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'web'; }
}
