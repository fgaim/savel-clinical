/**
 * Per-item assessment (cheap model, batched) and deterministic routing.
 *
 * The model labels each item on independent axes (target, harm, veracity, relevance,
 * significance). The action (Rebut / Flag / Amplify / No action) is then derived
 * in code from those labels by `route`, so the routing rules are explicit, testable and
 * cannot drift with a prompt: e.g. only SUPPORTED content can ever be routed to Amplify.
 */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { resolveStoryKey } from '@/lib/narratives';
import { parseJson, LLMUnavailable } from '@/lib/llm';
import { RESPONSE_WINDOW_DAYS } from '@/lib/queues';
import { prompt } from '@/lib/prompts';
import { createLogger } from '@/lib/logger';
import { score } from '@/lib/pipeline/score';
import { proposeEntity } from '@/lib/pipeline/entities';
import { refreshActorStance } from '@/lib/actor-stance';
import { sendPush, urgentFlag } from '@/lib/push';
import { linkClaims } from '@/lib/pipeline/claims';
import { enqueueFullText, enqueueSnapshot } from '@/lib/queue';
import { proposeDraft } from '@/lib/pipeline/auto-draft';
import { appliedVeracity, proposeFactCheck } from '@/lib/pipeline/fact-check';
import { bodyForPrompt, wantsFullText } from '@/lib/pipeline/fulltext';
import { activeTopics, matchTopic } from '@/lib/pipeline/watch';
import { mentionsEritrea } from '@/lib/lang';
import type { Action, Harm, Item, Source, Stance, Target, Veracity } from '@/generated/prisma/client';

const log = createLogger('triage');

export const BATCH_SIZE = 12;
const TEXT_CHARS = 1500;
/** The post's full text (E208) goes in at more length than a snippet: an argument needs its reasoning to be read. */
const BODY_CHARS = 4000;
const MAX_ATTEMPTS = 3;

export { TOPICS } from '@/lib/pipeline/triage-topics';
import { TOPICS } from '@/lib/pipeline/triage-topics';

const Row = z.object({
  ref: z.number().int(),
  relevance: z.number().int().min(0).max(10),
  significance: z.number().int().min(0).max(10),
  lang: z.string().max(8),
  target: z.enum(['ERITREA_TARGETED', 'ERITREA_POSITIVE', 'OTHER']),
  harm: z.enum(['NONE', 'ABUSE', 'DEHUMANIZATION', 'INCITEMENT']),
  veracity: z.enum(['SUPPORTED', 'REFUTED', 'MISLEADING', 'UNVERIFIED', 'NOT_A_CLAIM']),
  // Shown to readers; route() uses it only to catch a supportive author labelled as targeting Eritrea (E203). Optional so a reply without it still lands.
  stance: z.enum(['HOSTILE', 'CRITICAL', 'NEUTRAL', 'SUPPORTIVE']).optional(),
  topics: z.array(z.string()).max(3),
  claims: z.array(z.string().max(300)).max(3),
  story: z.string().max(80),
  one_liner: z.string().max(300),
  // What the post itself says, for readers who have not seen it (E208). Optional: an overridden prompt may not ask for it.
  synopsis: z.string().max(1200).optional(),
  why_it_matters: z.string().max(300),
  author_kind: z.enum(['PERSON', 'ORGANIZATION', 'OUTLET', 'ACCOUNT', 'NONE']),
  stated_author: z.string().max(120),
});
const Batch = z.object({ assessments: z.array(Row) });
export type RowT = z.infer<typeof Row>;

type ItemWithSource = Item & { source: Pick<Source, 'name' | 'tier' | 'params'> | null };

/** The fields the triage prompt reads; the eval harness passes plain fixtures of this shape. */
export type Labelable = Pick<Item, 'platform' | 'authorName' | 'authorHandle' | 'signals' | 'analystNote' | 'title' | 'text'> & { body?: string | null; source: Pick<Source, 'name'> | null };

/** One LLM call labelling a batch (no side effects). Shared by triage and the eval harness. */
export async function labelBatch(batch: Labelable[]) {
  return parseJson(await prompt('triage.system', { topics: TOPICS.join(', ') }), render(batch), Batch, 'triage', 'triage', 32000);
}

export function render(batch: Labelable[]): string {
  return batch
    .map((it, n) => {
      const sig = Object.entries((it.signals ?? {}) as Record<string, number>).map(([k, v]) => `${k}=${v}`).join(', ');
      return [
        `[${n}] platform: ${it.platform}${it.source ? ` · source: ${it.source.name}` : ' · captured by analyst'}`,
        it.authorName || it.authorHandle ? `author: ${[it.authorName, it.authorHandle].filter(Boolean).join(' ')}` : '',
        sig ? `signals: ${sig}` : '',
        it.analystNote ? `analyst note: ${it.analystNote}` : '',
        `title: ${it.title}`,
        it.body ? `full text: ${bodyForPrompt(it.body).slice(0, BODY_CHARS)}` : `text: ${it.text.slice(0, TEXT_CHARS)}`,
      ].filter(Boolean).join('\n');
    })
    .join('\n\n');
}

/** Deterministic routing from labels. The single place the action rules live. */
/**
 * `comment`: a reply under someone else's post (Item.parentUrl). It may need pushback or a report,
 * but it is never something to share: an anonymous comment has no reach of its own (E174).
 */
type RouteLabels = { relevance: number; significance: number; target: Target; harm: Harm; veracity: Veracity; topics?: string[]; stance?: Stance | null };

export function route(r: RouteLabels, opts: { comment?: boolean } = {}): Action {
  const action = routeLabels(r);
  return action === 'AMPLIFY' && opts.comment ? 'NO_ACTION' : action;
}

function routeLabels(r: RouteLabels): Action {
  if (r.relevance < 4) return 'NO_ACTION';
  // An author favourable to Eritrea is not attacking it: a "targeted" label beside a supportive stance
  // is a misread (typically an analysis whose title names the threat it exposes, E203).
  const target = r.target === 'ERITREA_TARGETED' && r.stance === 'SUPPORTIVE' ? 'ERITREA_POSITIVE' : r.target;
  // Rebut is for what is aimed at Eritrea: neutral news of a development, confirmed or not, is not
  // answered (the brief still reports it). Only an unverified claim that targets Eritrea is checked (E205).
  if (r.harm !== 'NONE' && target === 'ERITREA_TARGETED') return 'FLAG';
  if (r.harm === 'INCITEMENT' || r.harm === 'DEHUMANIZATION') return 'FLAG';
  if (target === 'ERITREA_TARGETED') {
    // Low-reach falsehoods (an ordinary account's trolling) are not worth a reply (E203).
    if ((r.veracity === 'REFUTED' || r.veracity === 'MISLEADING') && r.significance >= 4) return 'REBUT';
    if (r.veracity === 'UNVERIFIED' && r.significance >= 6) return 'REBUT'; // needs fact-check first
    if (r.veracity === 'NOT_A_CLAIM' && r.significance >= 6) return 'REBUT'; // hostile rhetoric with reach is worth answering
    // An accurately stated threat to Eritrea's sovereignty is a statement on record, answered as rhetoric (E201, E203).
    if (r.veracity === 'SUPPORTED' && r.significance >= 6) return 'REBUT';
    if (r.topics?.includes('sanctions-pressure') && r.significance >= 5) return 'REBUT'; // advocacy for outside measures: answer the case, not only the facts
    return 'NO_ACTION';
  }
  if (target === 'ERITREA_POSITIVE' && r.veracity === 'SUPPORTED' && r.significance >= 4) return 'AMPLIFY';
  return 'NO_ACTION';
}

function slug(s: string): string | null {
  const k = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 6).join('-');
  return k || null;
}

async function apply(it: ItemWithSource, r: RowT, model: string) {
  const allowed = new Set<string>(TOPICS);
  // Triaged again (on its full text, or by an operator): a verdict the fact-checker already applied
  // still stands, as a statement on record if the post targets Eritrea (E201).
  const fc = await prisma.factCheck.findFirst({ where: { itemId: it.id, status: 'APPLIED' }, orderBy: { createdAt: 'desc' }, select: { verdict: true } });
  if (fc) r = { ...r, veracity: appliedVeracity(fc.verdict, r.target) };
  const action = route(r, { comment: !!it.parentUrl });
  const updated = {
    status: 'TRIAGED' as const,
    relevance: r.relevance,
    significance: r.significance,
    lang: it.lang ?? (r.lang || undefined),
    target: r.target,
    harm: r.harm,
    veracity: r.veracity,
    stance: r.stance ?? null,
    action,
    topics: r.topics.filter((t) => allowed.has(t)).slice(0, 3),
    claims: r.claims.filter(Boolean),
    // A key an editor merged away is filed under the narrative it was merged into.
    storyKey: r.relevance >= 4 ? await resolveStoryKey(slug(r.story)) : null,
    oneLiner: r.one_liner,
    synopsis: r.synopsis?.trim() || null,
    whyItMatters: r.why_it_matters,
    triageModel: model,
    triagedAt: new Date(),
    // Items that need no action are closed automatically; the rest wait for a reviewer.
    reviewStatus: action === 'NO_ACTION' ? ('ACCEPTED' as const) : ('PENDING' as const),
    finalAction: action === 'NO_ACTION' ? ('NO_ACTION' as const) : null,
  };
  const topic = r.relevance >= 4 ? matchTopic({ ...it, oneLiner: r.one_liner, claims: r.claims }, await activeTopics()) : null;
  const s = score({ ...it, ...updated }, it.source, { pick: it.pick, watchTag: topic?.tag });
  await prisma.item.update({ where: { id: it.id }, data: { ...updated, watchTopicId: topic?.id ?? null, score: s } });
  await linkClaims(it.id).catch((e) => log.warn({ err: (e as Error).message, id: it.id }, 'claim linking failed'));
  if (action === 'REBUT' || action === 'AMPLIFY' || action === 'FLAG') {
    await proposeEntity(it.id, r.author_kind, r.stated_author);
  } else if (r.relevance >= 4) {
    await proposeEntity(it.id, r.author_kind, r.stated_author, { propose: false });
  }
  if (r.relevance >= 4) {
    const owner = await prisma.item.findUnique({ where: { id: it.id }, select: { entityId: true } });
    if (owner?.entityId) await refreshActorStance(owner.entityId);
  }
  // Urgent Flag posts reach the devices people turned alerts on for, not just the queue (E158).
  // Live posts only: a bootstrap run digging up last month must not set phones ringing.
  if (action === 'FLAG' && urgentFlag(r) && !it.bootstrapRunId && Date.now() - it.occurredAt.getTime() < 2 * 86_400_000) {
    await sendPush(null, { title: r.harm === 'INCITEMENT' ? 'Incitement to Flag' : 'Urgent post to Flag', body: r.one_liner || it.title || undefined, url: `/items/${it.id}`, tag: `flag-${it.id}` });
  }
  // A post said before the response window (typically from a bootstrap run) enriches claims,
  // stories, entities and the narrative radar, but nobody will answer it any more: no draft or
  // fact-check is proposed, and only abuse keeps its evidence (it may still be reported).
  const historical = !it.capturedById && it.occurredAt.getTime() < Date.now() - RESPONSE_WINDOW_DAYS * 86_400_000;
  // Preserve evidence for anything the team may act on or report.
  if (historical ? action === 'FLAG' : action === 'REBUT' || action === 'FLAG' || it.capturedById) await enqueueSnapshot({ itemId: it.id });
  // Readers and triage get the whole post, not the search snippet (E208); the fetch triages it again.
  if (r.relevance >= 4 && (!historical || action !== 'NO_ACTION') && wantsFullText(it)) await enqueueFullText({ itemId: it.id });
  if (historical) return;
  await proposeDraft(it.id).catch((e) => log.warn({ err: (e as Error).message, id: it.id }, 'agent draft not queued'));
  await proposeFactCheck(it.id).catch((e) => log.warn({ err: (e as Error).message, id: it.id }, 'fact-check not queued'));
}

async function triageBatch(batch: ItemWithSource[]): Promise<number> {
  const ids = batch.map((b) => b.id);
  await prisma.item.updateMany({ where: { id: { in: ids } }, data: { triageAttempts: { increment: 1 } } });
  try {
    const { data, model } = await labelBatch(batch);
    let done = 0;
    for (const row of data.assessments) {
      const it = batch[row.ref];
      if (!it) continue;
      await apply(it, row, model);
      done++;
    }
    if (done < batch.length) {
      await prisma.item.updateMany({
        where: { id: { in: ids }, status: 'NEW', triageAttempts: { gte: MAX_ATTEMPTS } },
        data: { status: 'FAILED' },
      });
    }
    return done;
  } catch (e) {
    if (e instanceof LLMUnavailable) {
      // An outage is not the items' fault: give the attempt back and let the caller stop. The
      // scheduler's next tick picks them up again (otherwise a burst of jobs during a gateway
      // restart burns every attempt in seconds and the items are lost as FAILED).
      await prisma.item.updateMany({ where: { id: { in: ids } }, data: { triageAttempts: { decrement: 1 } } });
      throw e;
    }
    log.warn({ err: (e as Error).message, n: batch.length }, 'triage batch failed');
    await prisma.item.updateMany({
      where: { id: { in: ids }, status: 'NEW', triageAttempts: { gte: MAX_ATTEMPTS } },
      data: { status: 'FAILED' },
    });
    return 0;
  }
}

/** Triage pending items (or the given ones). Returns how many were assessed. */
export async function triagePending(itemIds?: string[], limit = 200): Promise<number> {
  const items = await prisma.item.findMany({
    where: { status: 'NEW', triageAttempts: { lt: MAX_ATTEMPTS }, ...(itemIds?.length ? { id: { in: itemIds } } : {}) },
    include: { source: { select: { name: true, tier: true, params: true } } },
    // Captures first, then live collection, then bootstrap runs (newest first within each).
    orderBy: [{ capturedById: { sort: 'asc', nulls: 'last' } }, { bootstrapRunId: { sort: 'asc', nulls: 'first' } }, { collectedAt: 'desc' }],
    take: limit,
  });
  // Prefilter (no LLM): items from broad sources flagged `prefilter` that never mention
  // Eritrea in any monitored script are closed as irrelevant. Captures are never prefiltered.
  const skip = items.filter((it) => !it.capturedById && (it.source?.params as { prefilter?: boolean } | null)?.prefilter && !mentionsEritrea(`${it.title} ${it.text}`));
  if (skip.length) {
    await prisma.item.updateMany({
      where: { id: { in: skip.map((s) => s.id) } },
      data: { status: 'TRIAGED', relevance: 0, significance: 0, target: 'OTHER', harm: 'NONE', veracity: 'NOT_A_CLAIM', action: 'NO_ACTION', finalAction: 'NO_ACTION', reviewStatus: 'ACCEPTED', triageModel: 'prefilter', triagedAt: new Date(), score: -4 },
    });
  }
  const skipIds = new Set(skip.map((s) => s.id));
  const todo = items.filter((it) => !skipIds.has(it.id));
  let done = skip.length;
  for (let i = 0; i < todo.length; i += BATCH_SIZE) {
    try {
      done += await triageBatch(todo.slice(i, i + BATCH_SIZE));
    } catch (e) {
      if (!(e instanceof LLMUnavailable)) throw e;
      log.warn({ err: e.message, waiting: todo.length - i }, 'LLM unavailable; triage resumes on the next tick');
      break;
    }
  }
  if (items.length) log.info({ done, prefiltered: skip.length, total: items.length }, 'triage run');
  return done;
}
