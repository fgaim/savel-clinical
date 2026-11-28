'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { validTimeZone } from '@/lib/datetime';
import { prisma } from '@/lib/prisma';
import { signOut } from '@/lib/auth';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { invalidateShellCache } from '@/lib/shell';
import { promptDef, checkOverride, clearPromptCache } from '@/lib/prompts';
import { photoProblem, processPhoto, photoUrl } from '@/lib/photo';
import { audit } from '@/lib/audit';
import { config } from '@/lib/config';
import { ingest, itemIdForUrl, type RawItem } from '@/lib/pipeline/ingest';
import { archiveEnd } from '@/lib/pipeline/brief';
import { byline, checkLinks, takeRepoCopy } from '@/lib/articles';
import { articleSpeech, speaksDraft, speechHash } from '@/lib/speech';
import { figureName, figureProblem, placedFigures, processFigure } from '@/lib/article-figures';
import { differsFromPublished, publicArticlePath, publishedFigureNames, snapshotOf, type Correction, type PublishedArticle } from '@/lib/article-publish';
import { refreshClaim } from '@/lib/pipeline/claims';
import { proposeDraft } from '@/lib/pipeline/auto-draft';
import { applyFactCheck, overturnFactCheck, proposeFactCheck } from '@/lib/pipeline/fact-check';
import { notify, itemFollowers } from '@/lib/notify';
import { mentionedIds, plainMentions } from '@/lib/mentions';
import { TOPICS } from '@/lib/pipeline/triage-topics';
import { score } from '@/lib/pipeline/score';
import { KEY_LIFETIMES, createToken, hashToken } from '@/lib/api-tokens';
import { clientIp, hit } from '@/lib/rate-limit';
import { decryptSecret, encryptSecret, newSecret, verifyTotp } from '@/lib/mfa';
import { createSetPasswordLink, findValidToken } from '@/lib/auth-tokens';
import { sendEmail } from '@/lib/email';
import { leaveMemberBriefs, newSubscriberToken, parseSubscriberList, setSubscription, subscriberWhere } from '@/lib/subscribers';
import { getSetting, SETTINGS, validate, saveSettings, resetSetting } from '@/lib/settings';
import { configGroupById } from '@/lib/config-groups';
import { availableModels } from '@/lib/spend';
import { applyBriefSchedules, simpleCron } from '@/lib/schedules';
import { QUEUES, queue, enqueueBootstrap, enqueueBrief, enqueueBriefRegenerate, enqueueCommunity, enqueueScan, enqueueStanceBackfill, enqueueCollect, enqueueDraft, enqueueDraftVerify, enqueueEval, enqueueKb, enqueueSpeech, enqueueTriage } from '@/lib/queue';
import { bootstrapSources, MAX_SPAN_DAYS } from '@/lib/pipeline/bootstrap';
import { freeSourceId, sourceFromForm } from '@/lib/sources';
import { isYouTubeFeed, isYouTubeUrl, youTubeFeedUrl } from '@/lib/youtube';
import { SOURCE_KINDS, SOURCE_CATEGORIES, type SourceKind } from '@/lib/source-kinds';
import { actorWhere, findByName, linkActorPosts, mergeEntities, normName, undoMerge } from '@/lib/entities';
import { accountFromUrl, type Account } from '@/lib/accounts';
import { followActor, unfollowActor } from '@/lib/follow';
import { mergeNarratives } from '@/lib/narratives';
import { AI_COOLDOWN_MS, type Scope } from '@/lib/scan';
import type { Action, DraftKind, EntityKind, Prisma, Role } from '@/generated/prisma/client';

const ACTIONS = ['REBUT', 'FLAG', 'AMPLIFY', 'NO_ACTION'] as const;

export async function logout() {
  await signOut({ redirectTo: '/login' });
}

// ------------------------------------------------------------------ call for action
/**
 * The call-for-action lists. Editors +1 an item (it needs the action of its list), move it to
 * another list, or close it. Members record what they did (responses); responses never close
 * an item, since several members may answer one post. Close with no responses means "ignore":
 * the item becomes No action. Close after responses means "handled enough". Every change
 * returns to the page it came from; the queue page shows a toast with Undo.
 */
function backTo(formData: FormData): string | null {
  const next = String(formData.get('next') ?? '');
  return next.startsWith('/') ? next : null;
}

function redirectDone(next: string, params: Record<string, string>): never {
  const u = new URL(next, 'http://x');
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  redirect(`${u.pathname}${u.search}`);
}

/** The state Undo restores: review status, final action and whether it was closed. */
function undoState(it: { reviewStatus: string; finalAction: Action | null; closedAt: Date | null }): string {
  return `${it.reviewStatus}.${it.finalAction ?? 'none'}.${it.closedAt ? 'closed' : 'open'}`;
}

/** +1 (or take it back). The first +1 is also the editor decision the evaluation learns from. */
export async function voteItem(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const item = await prisma.item.findUniqueOrThrow({ where: { id }, select: { action: true, finalAction: true, reviewStatus: true, _count: { select: { responses: true } } } });
  const mine = await prisma.itemVote.findUnique({ where: { itemId_userId: { itemId: id, userId: user.id } } });
  if (mine) {
    await prisma.itemVote.delete({ where: { itemId_userId: { itemId: id, userId: user.id } } });
    const left = await prisma.itemVote.count({ where: { itemId: id } });
    // Nobody agrees any more and nobody acted: the AI's call is unchecked again.
    if (!left && !item._count.responses && item.reviewStatus === 'ACCEPTED') {
      await prisma.item.update({ where: { id }, data: { reviewStatus: 'PENDING', finalAction: null, reviewedById: null, reviewedAt: null } });
    }
    await audit(user.id, 'item.unvote', `item:${id}`);
  } else {
    await prisma.itemVote.create({ data: { itemId: id, userId: user.id } });
    if (item.reviewStatus === 'PENDING') {
      await prisma.item.update({ where: { id }, data: { reviewStatus: 'ACCEPTED', finalAction: item.finalAction ?? item.action, reviewedById: user.id, reviewedAt: new Date() } });
    }
    await audit(user.id, 'item.vote', `item:${id}`);
  }
  revalidatePath('/', 'layout');
  const next = backTo(formData);
  if (next) redirect(next);
}

/** Save an item to your personal Bookmarks list (/bookmarks), or remove it. */
export async function toggleBookmark(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const id = String(formData.get('id'));
  const existing = await prisma.itemBookmark.findUnique({ where: { itemId_userId: { itemId: id, userId: user.id } } });
  if (existing) {
    await prisma.itemBookmark.delete({ where: { itemId_userId: { itemId: id, userId: user.id } } });
    await audit(user.id, 'item.unbookmark', `item:${id}`);
  } else {
    await prisma.itemBookmark.create({ data: { itemId: id, userId: user.id } });
    await audit(user.id, 'item.bookmark', `item:${id}`);
  }
  revalidatePath(`/items/${id}`);
  revalidatePath('/bookmarks');
  const next = backTo(formData);
  if (next) redirect(next);
}

/** Move an item to another list (or to No action from the item page). +1s were for the old list. */
export async function moveItem(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const to = z.enum(ACTIONS).parse(formData.get('action'));
  const note = String(formData.get('note') ?? '').trim() || null;
  const item = await prisma.item.findUniqueOrThrow({ where: { id }, select: { action: true, finalAction: true, reviewStatus: true, closedAt: true } });
  const status = to === item.action ? 'ACCEPTED' : to === 'NO_ACTION' ? 'REJECTED' : 'CHANGED';
  const moved = to !== (item.finalAction ?? item.action);
  await prisma.item.update({ where: { id }, data: { reviewStatus: status, finalAction: to, reviewedById: user.id, reviewedAt: new Date(), ...(note ? { reviewNote: note } : {}) } });
  if (moved) await prisma.itemVote.deleteMany({ where: { itemId: id } });
  await audit(user.id, 'item.move', `item:${id}`, { to, note });
  // Moved into a list by a person: the agent drafts for it as it would after triage.
  if (status === 'CHANGED') await proposeDraft(id);
  invalidateShellCache();
  revalidatePath('/', 'layout');
  const next = backTo(formData);
  if (next) redirectDone(next, { done: id, did: moved ? 'moved' : 'saved', to, prev: undoState(item) });
}

/** Close: ignore it (no responses) or mark it handled enough (responses). */
export async function closeItem(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const item = await prisma.item.findUniqueOrThrow({ where: { id }, select: { action: true, finalAction: true, reviewStatus: true, closedAt: true, _count: { select: { responses: true } } } });
  const ignored = item._count.responses === 0;
  await prisma.item.update({
    where: { id },
    data: { closedAt: new Date(), closedById: user.id, ...(ignored ? { reviewStatus: 'REJECTED', finalAction: 'NO_ACTION', reviewedById: user.id, reviewedAt: new Date() } : {}) },
  });
  await audit(user.id, 'item.close', `item:${id}`, { responses: item._count.responses });
  invalidateShellCache();
  revalidatePath('/', 'layout');
  const next = backTo(formData);
  if (next) redirectDone(next, { done: id, did: ignored ? 'ignored' : 'closed', prev: undoState(item) });
}

/** Reopen a closed item in the list it is shown under. */
export async function reopenItem(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const into = z.enum(['REBUT', 'FLAG', 'AMPLIFY']).parse(formData.get('action'));
  const item = await prisma.item.findUniqueOrThrow({ where: { id }, select: { action: true, finalAction: true } });
  const wasIgnored = item.finalAction === 'NO_ACTION';
  await prisma.item.update({
    where: { id },
    data: { closedAt: null, closedById: null, ...(wasIgnored ? { finalAction: into, reviewStatus: into === item.action ? 'ACCEPTED' : 'CHANGED', reviewedById: user.id, reviewedAt: new Date() } : {}) },
  });
  await audit(user.id, 'item.reopen', `item:${id}`, { into });
  invalidateShellCache();
  revalidatePath('/', 'layout');
  const next = backTo(formData);
  if (next) redirect(next);
}

/** Undo a move or a close from the toast: put back the state the item had before. */
export async function undoReview(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const [status, final, open] = String(formData.get('prev') ?? '').split('.');
  const reviewStatus = z.enum(['PENDING', 'ACCEPTED', 'CHANGED', 'REJECTED']).parse(status);
  const finalAction = final === 'none' ? null : z.enum(ACTIONS).parse(final);
  await prisma.item.update({
    where: { id },
    data: { reviewStatus, finalAction, ...(reviewStatus === 'PENDING' ? { reviewedById: null, reviewedAt: null } : {}), ...(open === 'open' ? { closedAt: null, closedById: null } : {}) },
  });
  await audit(user.id, 'item.review_undo', `item:${id}`, { reviewStatus, finalAction });
  invalidateShellCache();
  revalidatePath('/', 'layout');
  const next = backTo(formData);
  if (next) redirect(next);
}

const RESPONSE_KINDS = ['REPLY', 'POST', 'REPORT', 'SHARE', 'TRANSLATION', 'OTHER'] as const;

/** A member records what they did. The item stays open: others may respond too. */
export async function recordResponse(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const user = await requireAuth('ANALYST');
  const itemId = String(formData.get('id'));
  const parsed = z.object({
    kind: z.enum(RESPONSE_KINDS),
    url: z.union([z.literal(''), z.string().url().regex(/^https?:\/\//)]),
    note: z.string().max(500),
    draftId: z.string().max(40),
  }).safeParse({ kind: formData.get('kind'), url: String(formData.get('url') ?? '').trim(), note: String(formData.get('note') ?? '').trim(), draftId: String(formData.get('draftId') ?? '') });
  if (!parsed.success) return { ok: false, error: 'The link must be a full web address (https://…).' };
  const { kind, url, note, draftId } = parsed.data;
  const draft = draftId ? await prisma.draft.findFirst({ where: { id: draftId, itemId }, select: { id: true, status: true } }) : null;
  // Only approved text is posted from a draft; the draft then shows as posted.
  if (draftId && (!draft || (draft.status !== 'APPROVED' && draft.status !== 'USED'))) {
    return { ok: false, error: 'Only approved drafts can be recorded as posted.' };
  }
  // Guard against rapid double-clicks creating duplicate responses within 15 seconds.
  const recentDuplicate = await prisma.itemResponse.findFirst({
    where: {
      itemId,
      userId: user.id,
      kind,
      url: url || null,
      note: note || null,
      createdAt: { gte: new Date(Date.now() - 15_000) },
    },
    select: { id: true },
  });
  if (!recentDuplicate) {
    const r = await prisma.itemResponse.create({ data: { itemId, userId: user.id, kind, url: url || null, note: note || null, draftId: draft?.id ?? null } });
    if (draft?.status === 'APPROVED') await prisma.draft.update({ where: { id: draft.id }, data: { status: 'USED', usedUrl: url || null } }); // updatedById stays the approver (two-person rule)
    await audit(user.id, 'response.add', `item:${itemId}`, { response: r.id, kind, url: url || null, draftId: draft?.id ?? null });
  }
  invalidateShellCache();
  revalidatePath(`/items/${itemId}`);
  return { ok: true };
}

/** Take back a response you recorded (an admin may remove anyone's). */
export async function removeResponse(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const id = String(formData.get('id'));
  const r = await prisma.itemResponse.findUniqueOrThrow({ where: { id }, select: { itemId: true, userId: true } });
  if (r.userId !== user.id) await requireAuth('ADMIN');
  await prisma.itemResponse.delete({ where: { id } });
  await audit(user.id, 'response.remove', `item:${r.itemId}`, { response: id });
  invalidateShellCache();
  revalidatePath(`/items/${r.itemId}`);
  const next = backTo(formData);
  if (next && !next.startsWith(`/items/${r.itemId}`)) redirect(next);
}

export async function requestDraft(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const itemId = String(formData.get('id'));
  const kind = z.enum(['REBUTTAL_THREAD', 'SHORT_REPLY', 'ARTICLE', 'PLATFORM_REPORT', 'SHARE_POST', 'LETTER_TO_EDITOR', 'ACADEMIC_RESPONSE', 'TRANSLATION']).parse(formData.get('kind')) as DraftKind;
  const lang = z.enum(['ti', 'am', 'ar', 'en']).optional().parse(formData.get('lang') || undefined);
  await enqueueDraft({ itemId, kind, userId: user.id, lang });
  await audit(user.id, 'draft.request', `item:${itemId}`, { kind, lang });
  redirect(`/items/${itemId}?drafting=1`);
}

export async function retriage(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  await prisma.item.update({ where: { id }, data: { status: 'NEW', triageAttempts: 0, reviewStatus: 'PENDING', finalAction: null } });
  await prisma.itemVote.deleteMany({ where: { itemId: id } }); // +1s were for the old assessment
  await enqueueTriage({ itemIds: [id] });
  await audit(user.id, 'item.retriage', `item:${id}`);
  redirect(`/items/${id}`);
}

// ------------------------------------------------------------------ capture
export async function capture(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const url = String(formData.get('url') ?? '').trim();
  const text = String(formData.get('text') ?? '').trim();
  const note = String(formData.get('note') ?? '').trim() || undefined;
  const author = String(formData.get('author') ?? '').trim() || undefined;
  if (!url) redirect('/capture?error=url');

  let raw: RawItem | undefined;
  if (text) {
    raw = { url, title: text.slice(0, 120), text, author_name: author, platform: platformOf(url) };
  } else {
    try {
      const res = await fetch(`${config.collectorUrl()}/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
        signal: AbortSignal.timeout(60_000),
      });
      const body = (await res.json()) as { item?: RawItem; error?: string };
      if (!body.item) redirect(`/capture?error=extract&msg=${encodeURIComponent(body.error ?? 'extraction failed')}&url=${encodeURIComponent(url)}`);
      raw = { ...body.item, author_name: author ?? body.item.author_name };
    } catch (e) {
      if ((e as { digest?: string }).digest?.startsWith('NEXT_REDIRECT')) throw e;
      redirect(`/capture?error=extract&msg=${encodeURIComponent('collector unavailable')}&url=${encodeURIComponent(url)}`);
    }
  }
  const [id] = await ingest([raw!], { capturedById: user.id, note });
  const itemId = id ?? (await itemIdForUrl(url));
  if (id) await enqueueTriage({ itemIds: [id] });
  await audit(user.id, 'item.capture', itemId ? `item:${itemId}` : undefined, { url });
  redirect(itemId ? `/items/${itemId}` : '/feed');
}

function platformOf(url: string): string {
  const host = url.replace(/^https?:\/\/(www\.|m\.|mobile\.)?/, '').split('/')[0].toLowerCase();
  const map: [string, string][] = [['x.com', 'x'], ['twitter.com', 'x'], ['facebook.com', 'facebook'], ['tiktok.com', 'tiktok'], ['youtube.com', 'youtube'], ['youtu.be', 'youtube'], ['reddit.com', 'reddit'], ['t.me', 'telegram'], ['wikipedia.org', 'wikipedia'], ['instagram.com', 'instagram']];
  return map.find(([k]) => host === k || host.endsWith(`.${k}`))?.[1] ?? 'web';
}

// ------------------------------------------------------------------ sources
export async function runSourceNow(formData: FormData) {
  const user = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  await enqueueCollect({ sourceId: id, manual: true });
  await audit(user.id, 'source.run', `source:${id}`);
  revalidatePath('/admin/sources');
  const back = String(formData.get('back') ?? '');
  if (back.startsWith('/admin/sources/')) redirect(back);
}

export async function runAllSources() {
  const user = await requireAuth('ADMIN');
  const sources = await prisma.source.findMany({ where: { enabled: true }, select: { id: true, kind: true } });
  const seen: Record<string, number> = {};
  for (const s of sources) {
    const n = (seen[s.kind] = (seen[s.kind] ?? -1) + 1);
    await enqueueCollect({ sourceId: s.id, manual: true }, n * (s.kind === 'reddit' ? 20_000 : s.kind === 'youtube' ? 30_000 : 5_000));
  }
  await audit(user.id, 'source.run_all', undefined, { n: sources.length });
  revalidatePath('/admin/sources');
}

export async function toggleSource(formData: FormData) {
  const user = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const s = await prisma.source.findUniqueOrThrow({ where: { id } });
  await prisma.source.update({ where: { id }, data: { enabled: !s.enabled } });
  await audit(user.id, 'source.toggle', `source:${id}`, { enabled: !s.enabled });
  revalidatePath('/admin/sources');
  revalidatePath(`/admin/sources/${id}`);
}

const SourceFields = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(SOURCE_CATEGORIES),
  tier: z.coerce.number().int().min(1).max(3),
  main: z.string().trim().min(1).max(2000),
  query: z.string().max(300).optional(),
  timeRange: z.enum(['day', 'week', 'month']).optional(),
  prefilter: z.boolean(),
  maxItems: z.coerce.number().int().min(1).max(500),
  maxAgeDays: z.coerce.number().int().min(1).max(60),
  intervalMinutes: z.coerce.number().int().min(15).max(10_080),
});

function sourceFields(formData: FormData) {
  const opt = (k: string) => (formData.get(k) == null || formData.get(k) === '' ? undefined : String(formData.get(k)));
  return SourceFields.safeParse({
    name: formData.get('name'), category: formData.get('category'), tier: formData.get('tier'), main: formData.get('main'), query: opt('query'), timeRange: opt('timeRange'),
    prefilter: formData.get('prefilter') === 'on', maxItems: formData.get('maxItems'), maxAgeDays: formData.get('maxAgeDays'), intervalMinutes: formData.get('intervalMinutes'),
  });
}

/** A YouTube channel link given as a feed address becomes the channel's own feed. */
async function resolveFeed(kind: SourceKind, url: string): Promise<{ url: string } | { error: string }> {
  if (kind !== 'rss' || !isYouTubeUrl(url) || isYouTubeFeed(url)) return { url };
  return youTubeFeedUrl(url);
}

/** A feed address must be a web address; anything else the collector cannot fetch. */
function badFeedUrl(kind: SourceKind, url: string) {
  return kind === 'rss' && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url);
}

/** Add a source by hand (Admin → Sources → Add source). The YAML registry never overwrites it. */
export async function createSource(formData: FormData) {
  const user = await requireAuth('ADMIN');
  const kind = z.enum(SOURCE_KINDS).parse(formData.get('kind'));
  const f = sourceFields(formData);
  if (!f.success) redirect(`/admin/sources/new?kind=${kind}&error=form`);
  const built = sourceFromForm(kind, f.data);
  const forParam = formData.get('for') === 'youtube' ? '&for=youtube' : '';
  if (badFeedUrl(kind, built.url)) redirect(`/admin/sources/new?kind=${kind}${forParam}&error=url`);
  const feed = await resolveFeed(kind, built.url);
  if ('error' in feed) redirect(`/admin/sources/new?kind=${kind}${forParam}&error=youtube`);
  const { url, params } = { url: feed.url, params: built.params };
  const id = await freeSourceId(f.data.name);
  await prisma.source.create({
    data: { id, kind, url, params: params as Prisma.InputJsonObject, name: f.data.name, category: f.data.category, tier: f.data.tier, maxItems: f.data.maxItems, maxAgeDays: f.data.maxAgeDays, intervalMinutes: f.data.intervalMinutes, enabled: formData.get('enabled') === 'on', createdById: user.id },
  });
  await audit(user.id, 'source.create', `source:${id}`, { kind, name: f.data.name });
  revalidatePath('/admin/sources');
  redirect(`/admin/sources/${id}?saved=created`);
}

/** Edit a source's settings. From then on, re-seeding from YAML leaves it alone. */
export async function updateSource(formData: FormData) {
  const user = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const s = await prisma.source.findUniqueOrThrow({ where: { id } });
  const kind = z.enum(SOURCE_KINDS).parse(s.kind);
  const f = sourceFields(formData);
  if (!f.success) redirect(`/admin/sources/${id}?error=form`);
  const built = sourceFromForm(kind, f.data, (s.params ?? {}) as Record<string, unknown>);
  if (badFeedUrl(kind, built.url)) redirect(`/admin/sources/${id}?error=url`);
  const feed = await resolveFeed(kind, built.url);
  if ('error' in feed) redirect(`/admin/sources/${id}?error=youtube`);
  const { url, params } = { url: feed.url, params: built.params };
  const data = { url, params: params as Prisma.InputJsonObject, name: f.data.name, category: f.data.category, tier: f.data.tier, maxItems: f.data.maxItems, maxAgeDays: f.data.maxAgeDays, intervalMinutes: f.data.intervalMinutes };
  const changed = Object.entries(data).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((s as Record<string, unknown>)[k])).map(([k]) => k);
  if (changed.length) {
    await prisma.source.update({ where: { id }, data: { ...data, editedById: user.id, editedAt: new Date() } });
    await audit(user.id, 'source.update', `source:${id}`, { changed });
  }
  revalidatePath('/admin/sources');
  revalidatePath(`/admin/sources/${id}`);
  redirect(`/admin/sources/${id}?saved=${changed.length ? '1' : 'none'}`);
}

export type SourceTest = { ok: boolean; found: number; relevant: number; samples: { title: string; url: string }[]; error?: string; at: number } | null;

/**
 * Fetch a source with the form's current settings, without saving or collecting anything, so an
 * admin sees what it would bring in before turning it on.
 */
export async function testSource(_prev: SourceTest, formData: FormData): Promise<SourceTest> {
  await requireAuth('ADMIN');
  const id = formData.get('id');
  const saved = id ? await prisma.source.findUnique({ where: { id: String(id) } }) : null;
  const kind = z.enum(SOURCE_KINDS).parse(saved?.kind ?? formData.get('kind'));
  const f = sourceFields(formData);
  if (!f.success) return { ok: false, found: 0, relevant: 0, samples: [], error: 'Fill in the required fields first.', at: Date.now() };
  const built = sourceFromForm(kind, f.data, (saved?.params ?? {}) as Record<string, unknown>);
  if (badFeedUrl(kind, built.url)) return { ok: false, found: 0, relevant: 0, samples: [], error: 'The feed address must start with http:// or https://.', at: Date.now() };
  const feed = await resolveFeed(kind, built.url);
  if ('error' in feed) return { ok: false, found: 0, relevant: 0, samples: [], error: feed.error, at: Date.now() };
  const { url, params } = { url: feed.url, params: built.params };
  const { fetchSource } = await import('@/lib/pipeline/collect');
  const { mentionsEritrea } = await import('@/lib/lang');
  const { items, error } = await fetchSource({ kind, url, params: params as Prisma.JsonObject, maxItems: Math.min(f.data.maxItems, 60), maxAgeDays: f.data.maxAgeDays });
  const relevant = items.filter((i) => mentionsEritrea(`${i.title ?? ''} ${i.text ?? ''}`));
  const shown = (relevant.length ? relevant : items).slice(0, 5).map((i) => ({ title: (i.title || i.text || i.url).slice(0, 140), url: i.url }));
  return { ok: !error && items.length > 0, found: items.length, relevant: relevant.length, samples: shown, error: error ?? (items.length ? undefined : 'Nothing came back. Check the address or search.'), at: Date.now() };
}

// ------------------------------------------------------------------ bootstrap
const BootstrapForm = z.object({
  since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sourceIds: z.array(z.string().min(1)).min(1),
  dryRun: z.boolean(),
});

/** Start a bootstrap run (lib/pipeline/bootstrap.ts): a dry run only counts what would come in. */
export async function startBootstrap(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const f = BootstrapForm.safeParse({ since: formData.get('since'), until: formData.get('until'), sourceIds: formData.getAll('sourceId').map(String), dryRun: formData.get('dryRun') === 'on' });
  if (!f.success) redirect('/admin/bootstrap?error=form');
  const since = new Date(`${f.data.since}T00:00:00Z`);
  // The end day is included up to now.
  const until = new Date(Math.min(Date.now(), new Date(`${f.data.until}T00:00:00Z`).getTime() + 86_400_000 - 1));
  if (!(since < until) || until.getTime() - since.getTime() > MAX_SPAN_DAYS * 86_400_000) redirect('/admin/bootstrap?error=window');
  const active = await prisma.bootstrapRun.count({ where: { status: { in: ['QUEUED', 'COLLECTING', 'TRIAGING', 'ENRICHING'] } } });
  if (active) redirect('/admin/bootstrap?error=busy');
  const allowed = new Set((await bootstrapSources()).map((s) => s.id));
  const sourceIds = f.data.sourceIds.filter((id) => allowed.has(id));
  if (!sourceIds.length) redirect('/admin/bootstrap?error=form');
  const run = await prisma.bootstrapRun.create({ data: { since, until, sourceIds, dryRun: f.data.dryRun, createdById: admin.id } });
  await enqueueBootstrap({ runId: run.id, step: 'collect' });
  await audit(admin.id, 'bootstrap.start', `bootstrap:${run.id}`, { since: f.data.since, until: f.data.until, sources: sourceIds.length, dryRun: f.data.dryRun });
  redirect(`/admin/bootstrap?started=${run.id}`);
}

/** Stop a run between steps. What it already stored stays (and is triaged like any post). */
export async function cancelBootstrap(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const { count } = await prisma.bootstrapRun.updateMany({ where: { id, status: { in: ['QUEUED', 'COLLECTING', 'TRIAGING', 'ENRICHING'] } }, data: { status: 'CANCELLED', finishedAt: new Date() } });
  if (count) await audit(admin.id, 'bootstrap.cancel', `bootstrap:${id}`);
  revalidatePath('/admin/bootstrap');
}

/** Posts whose triage failed for good get another chance (e.g. after an outage). */
export async function retryFailedTriage() {
  const admin = await requireAuth('ADMIN');
  const { count } = await prisma.item.updateMany({ where: { status: 'FAILED' }, data: { status: 'NEW', triageAttempts: 0 } });
  if (count) await enqueueTriage({});
  await audit(admin.id, 'triage.retry_failed', undefined, { n: count });
  redirect(`/admin/bootstrap?retried=${count}`);
}

// ------------------------------------------------------------------ entities
export async function setEntityStatus(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const status = z.enum(['CONFIRMED', 'DISMISSED', 'PROPOSED']).parse(formData.get('status'));
  await prisma.entity.update({ where: { id }, data: { status, confirmedById: status === 'CONFIRMED' ? user.id : null } });
  // "Not an actor": its posts are unlinked; the record stays (with its names and accounts) so
  // the same byline or account is never proposed again. Restoring makes it a proposal again.
  if (status === 'DISMISSED') await prisma.item.updateMany({ where: { entityId: id }, data: { entityId: null } });
  await audit(user.id, `entity.${status.toLowerCase()}`, `entity:${id}`);
  revalidatePath('/entities', 'layout');
}

/**
 * Edit an actor's public profile: name, kind, the other names it goes by, stated affiliation, bio.
 * A rename keeps the old name as an alias so later posts under it still resolve here. A name
 * another actor already goes by is a duplicate: the editor is offered a merge instead.
 */
export async function updateEntity(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const e = await prisma.entity.findUniqueOrThrow({ where: { id }, select: { displayName: true, aliases: true } });
  const displayName = String(formData.get('displayName') ?? '').trim().replace(/\s+/g, ' ').slice(0, 200);
  if (displayName.length < 2) redirect(`/entities/${id}?error=name`);
  const typed = String(formData.get('aliases') ?? '').split(/[\n,;]/).map(normName).filter((a) => a.length >= 2).slice(0, 50);
  const aliases = [...new Set([normName(displayName), normName(e.displayName), ...typed])];
  for (const a of aliases) {
    const other = await findByName(a, id);
    if (other) redirect(`/entities/${id}?conflict=${other.id}&name=${encodeURIComponent(a)}`);
  }
  const data = {
    displayName,
    kind: z.enum(['PERSON', 'ORGANIZATION', 'OUTLET', 'ACCOUNT']).parse(formData.get('kind')) as EntityKind,
    statedAffiliation: String(formData.get('statedAffiliation') ?? '').trim().slice(0, 300) || null,
    publicBio: String(formData.get('publicBio') ?? '').trim().slice(0, 2000) || null,
    aliases,
    editedById: user.id,
    editedAt: new Date(),
  };
  await prisma.entity.update({ where: { id }, data });
  await linkActorPosts(id);
  await audit(user.id, 'entity.update', `entity:${id}`, { ...data, editedAt: undefined, renamedFrom: e.displayName !== displayName ? e.displayName : undefined });
  redirect(`/entities/${id}?saved=1`);
}

export type NewActorResult = { error?: string; existing?: { id: string; name: string; why: string } } | null;

/**
 * Add a known actor by hand (E161). Identity only as the actor publicly states it: an account is
 * linked to a person, organization or outlet only with a link where they say it is theirs. Stops
 * at a name or account another actor already has, and attaches posts already collected from it.
 */
export async function createEntity(_prev: NewActorResult, formData: FormData): Promise<NewActorResult> {
  const user = await requireAuth('EDITOR');
  const kind = z.enum(['PERSON', 'ORGANIZATION', 'OUTLET', 'ACCOUNT']).parse(formData.get('kind')) as EntityKind;
  const displayName = String(formData.get('displayName') ?? '').trim().replace(/\s+/g, ' ').slice(0, 200);
  if (displayName.length < 2) return { error: 'The name needs at least two characters.' };
  const typed = String(formData.get('aliases') ?? '').split(/[\n,;]/).map(normName).filter((a) => a.length >= 2).slice(0, 50);
  const aliases = [...new Set([normName(displayName), ...typed])];
  const links = String(formData.get('accounts') ?? '').split(/\s+/).map((x) => x.trim()).filter(Boolean).slice(0, 20);
  const accounts: Account[] = [];
  for (const l of links) {
    const a = accountFromUrl(l);
    if (!a) return { error: `Not a profile link erena can read: ${l.slice(0, 80)}. Use links like https://x.com/name, https://youtube.com/@name, https://t.me/name or https://reddit.com/user/name.` };
    if (!accounts.some((x) => x.platform === a.platform && x.handle === a.handle)) accounts.push(a);
  }
  const evidence = String(formData.get('evidenceUrl') ?? '').trim();
  if (accounts.length && kind !== 'ACCOUNT' && !/^https?:\/\/\S+\.\S+/.test(evidence)) return { error: 'Add a link where they publicly say these accounts are theirs, such as their website or verified profile. We never link an account to someone on a guess.' };
  for (const a of aliases) {
    const other = await findByName(a);
    if (other) return { existing: { id: other.id, name: other.displayName, why: `already goes by “${a}”` } };
  }
  for (const a of accounts) {
    const other = await prisma.entityAccount.findUnique({ where: { platform_handle: { platform: a.platform, handle: a.handle } }, select: { entity: { select: { id: true, displayName: true } } } });
    if (other) return { existing: { id: other.entity.id, name: other.entity.displayName, why: `already has the ${a.platform} account ${a.handle}` } };
  }
  const now = new Date();
  const e = await prisma.entity.create({
    data: {
      kind, displayName, aliases, status: 'CONFIRMED', confirmedById: user.id, editedById: user.id, editedAt: now,
      statedAffiliation: String(formData.get('statedAffiliation') ?? '').trim().slice(0, 300) || null,
      publicBio: String(formData.get('publicBio') ?? '').trim().slice(0, 2000) || null,
      accounts: { create: accounts.map((a) => ({ platform: a.platform, handle: a.handle, publicUrl: a.publicUrl, linkSourceUrl: kind === 'ACCOUNT' ? a.publicUrl : evidence })) },
      attributes: evidence ? { create: { field: 'stated_name', value: displayName, sourceUrl: evidence } } : undefined,
    },
  });
  const linked = await linkActorPosts(e.id);
  await audit(user.id, 'entity.create', `entity:${e.id}`, { kind, displayName, accounts: accounts.map((a) => `${a.platform}:${a.handle}`), linked });
  revalidatePath('/entities');
  redirect(`/entities/${e.id}?created=${linked}`);
}

/**
 * Set an actor's stance by hand (E162), with the reason, or clear it to go back to the stance
 * worked out from its posts. The label describes what it posts about Eritrea, not who it is.
 */
export async function setEntityStance(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const raw = String(formData.get('stance') ?? '');
  const reason = String(formData.get('reason') ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);
  if (raw === '') {
    await prisma.entity.update({ where: { id }, data: { stance: null, stanceReason: null, stanceById: null, stanceAt: null } });
    await audit(user.id, 'entity.stance', `entity:${id}`, { stance: null });
    revalidatePath(`/entities/${id}`);
    redirect(`/entities/${id}?saved=stance`);
  }
  const stance = z.enum(['HOSTILE', 'CRITICAL', 'NEUTRAL', 'SUPPORTIVE']).parse(raw);
  if (reason.length < 5) redirect(`/entities/${id}?error=reason`);
  await prisma.entity.update({ where: { id }, data: { stance, stanceReason: reason, stanceById: user.id, stanceAt: new Date() } });
  await audit(user.id, 'entity.stance', `entity:${id}`, { stance, reason });
  revalidatePath(`/entities/${id}`);
  redirect(`/entities/${id}?saved=stance`);
}

/** Follow an actor's accounts (E163): a source per account, collected right away. */
export async function followEntity(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const r = await followActor(id, user.id);
  const started = [...r.added, ...r.resumed];
  for (const [n, sourceId] of started.entries()) await enqueueCollect({ sourceId, manual: true }, n * 5_000);
  if (started.length) await audit(user.id, 'entity.follow', `entity:${id}`, { added: r.added, resumed: r.resumed });
  revalidatePath(`/entities/${id}`);
  revalidatePath('/admin/sources');
  redirect(`/entities/${id}?followed=${started.length}${r.problems.length ? `&msg=${encodeURIComponent(r.problems.join(' '))}` : ''}`);
}

export async function unfollowEntity(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const n = await unfollowActor(id);
  if (n) await audit(user.id, 'entity.unfollow', `entity:${id}`, { sources: n });
  revalidatePath(`/entities/${id}`);
  revalidatePath('/admin/sources');
  redirect(`/entities/${id}?saved=unfollowed`);
}

/** Background jobs (E164): run a failed job again. */
export async function retryJob(formData: FormData) {
  const user = await requireAuth('ADMIN');
  const { retryJob: retry, QUEUE_INFO } = await import('@/lib/jobs');
  const key = z.enum(Object.keys(QUEUE_INFO) as [keyof typeof QUEUE_INFO, ...(keyof typeof QUEUE_INFO)[]]).parse(formData.get('queue'));
  const id = z.string().min(1).max(200).parse(formData.get('id'));
  const ok = await retry(key, id);
  if (ok) await audit(user.id, 'job.retry', undefined, { queue: key, id });
  redirect(`/admin/jobs?retried=${ok ? 1 : 0}`);
}

/** Run every failed job in one queue again. */
export async function retryFailedJobs(formData: FormData) {
  const user = await requireAuth('ADMIN');
  const { QUEUE_INFO } = await import('@/lib/jobs');
  const key = z.enum(Object.keys(QUEUE_INFO) as [keyof typeof QUEUE_INFO, ...(keyof typeof QUEUE_INFO)[]]).parse(formData.get('queue'));
  const q = queue(QUEUES[key]);
  const n = await q.getJobCountByTypes('failed');
  if (n) {
    await q.retryJobs({ state: 'failed', count: 100 });
    await audit(user.id, 'job.retry_all', undefined, { queue: key, n });
  }
  redirect(`/admin/jobs?retried=${n}`);
}

/** Label the stance of older relevant posts (E162), so actors' stance records are complete. */
export async function startStanceBackfill() {
  const user = await requireAuth('ADMIN');
  const { unlabelledWhere } = await import('@/lib/pipeline/stance');
  const { STANCE_WINDOW_DAYS } = await import('@/lib/actor-stance');
  const n = await prisma.item.count({ where: unlabelledWhere(STANCE_WINDOW_DAYS) });
  if (n) {
    await enqueueStanceBackfill({ days: STANCE_WINDOW_DAYS, userId: user.id });
    await audit(user.id, 'stance.backfill', undefined, { posts: n, days: STANCE_WINDOW_DAYS });
  }
  redirect(`/entities?labelling=${n}`);
}

/** Merge one actor into another (E148): posts, accounts and flags move; its names become aliases. */
export async function mergeEntity(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const sourceId = String(formData.get('sourceId'));
  const targetId = String(formData.get('targetId'));
  const back = String(formData.get('back') ?? '');
  if (sourceId === targetId) redirect(`/entities/${targetId}`);
  const { moved, source } = await mergeEntities(sourceId, targetId, user.id);
  await audit(user.id, 'entity.merge', `entity:${targetId}`, { from: source.id, name: source.displayName, moved });
  revalidatePath('/entities', 'layout');
  redirect(back === 'duplicates' ? `/entities?view=duplicates&merged=${encodeURIComponent(source.displayName)}` : `/entities/${targetId}?merged=${encodeURIComponent(source.displayName)}`);
}

/** Undo a merge (within MERGE_UNDO_DAYS): the merged actor comes back with what moved. */
export async function undoEntityMerge(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const mergeId = z.string().min(1).max(40).parse(formData.get('mergeId'));
  const targetId = String(formData.get('targetId') ?? '');
  let restored: { sourceId: string; name: string };
  try {
    restored = await undoMerge(mergeId, user.id);
  } catch {
    redirect(`/entities/${targetId}?error=unmerge`);
  }
  await audit(user.id, 'entity.unmerge', `entity:${restored.sourceId}`, { from: targetId, name: restored.name, mergeId });
  revalidatePath('/entities', 'layout');
  redirect(`/entities/${restored.sourceId}?unmerged=1`);
}

/** Two actors that look alike but are not the same: never suggested as duplicates again. */
export async function markNotSameEntity(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const a = String(formData.get('a'));
  const b = String(formData.get('b'));
  const back = String(formData.get('back') ?? '');
  const [ea, eb] = await Promise.all([prisma.entity.findUniqueOrThrow({ where: { id: a }, select: { notSameAs: true } }), prisma.entity.findUniqueOrThrow({ where: { id: b }, select: { notSameAs: true } })]);
  await prisma.$transaction([
    prisma.entity.update({ where: { id: a }, data: { notSameAs: [...new Set([...ea.notSameAs, b])] } }),
    prisma.entity.update({ where: { id: b }, data: { notSameAs: [...new Set([...eb.notSameAs, a])] } }),
  ]);
  await audit(user.id, 'entity.not_same', `entity:${a}`, { other: b });
  revalidatePath('/entities', 'layout');
  redirect(back === 'duplicates' ? '/entities?view=duplicates' : `/entities/${a}`);
}

/** Link a public account to an entity: only with the URL where the entity itself published that link. */
export async function linkAccount(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const entityId = String(formData.get('entityId'));
  const platform = String(formData.get('platform') ?? '').trim().toLowerCase();
  const handle = String(formData.get('handle') ?? '').trim();
  const linkSourceUrl = String(formData.get('linkSourceUrl') ?? '').trim();
  if (!platform || !handle || !/^https?:\/\//.test(linkSourceUrl)) redirect(`/entities/${entityId}?error=link`);
  await prisma.entityAccount.upsert({
    where: { platform_handle: { platform, handle } },
    create: { entityId, platform, handle, linkSourceUrl },
    update: { entityId, linkSourceUrl },
  });
  await audit(user.id, 'entity.link_account', `entity:${entityId}`, { platform, handle, linkSourceUrl });
  await linkActorPosts(entityId);
  revalidatePath(`/entities/${entityId}`);
}

// ------------------------------------------------------------------ briefs

// ------------------------------------------------------------------ users
export async function createUser(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const email = z.email().parse(String(formData.get('email') ?? '').trim().toLowerCase());
  const name = String(formData.get('name') ?? '').trim() || null;
  const role = z.enum(['ANALYST', 'EDITOR', 'ADMIN']).parse(formData.get('role')) as Role;
  if (await prisma.user.findUnique({ where: { email } })) redirect('/admin/users?error=exists');
  // No password is set or shared: the invitee chooses one through a one-time link.
  const user = await prisma.user.create({ data: { email, name, role, invitedById: admin.id } });
  const link = await createSetPasswordLink(user.id, 'INVITE');
  const emailed = formData.get('sendEmail') ? (await sendEmail(email, 'You are invited to erena.fyi', `Hello${name ? ` ${name}` : ''},\n\nYou have been invited to the erena.fyi Portal as ${role.toLowerCase()}.\n\nSet your password here (valid for 7 days): ${link}\n\nIf you did not expect this, ignore this email.`)).sent : false;
  await audit(admin.id, 'user.create', `user:${user.id}`, { email, role, emailed });
  // Show the link once via a short-lived httpOnly cookie, not the URL (history, proxy logs).
  (await cookies()).set('erena_flash', JSON.stringify({ email, link, emailed }), { httpOnly: true, sameSite: 'strict', maxAge: 300, path: '/admin/users' });
  redirect(`/admin/users/${user.id}?created=1`);
}

export async function sendResetLink(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: { email: true, passwordHash: true } });
  const invite = !user.passwordHash;
  const link = await createSetPasswordLink(id, invite ? 'INVITE' : 'RESET');
  const emailed = formData.get('sendEmail')
    ? (await sendEmail(user.email, invite ? 'You are invited to erena.fyi' : 'Reset your erena.fyi password', invite ? `You have been invited to the erena.fyi Portal.\n\nSet your password here (valid for 7 days): ${link}\n\nIf you did not expect this, ignore this email.` : `Set a new password here (valid for 24 hours): ${link}\n\nIf you did not ask for this, tell your administrator.`)).sent
    : false;
  await audit(admin.id, invite ? 'user.invite_link' : 'user.reset_link', `user:${id}`, { emailed });
  (await cookies()).set('erena_flash', JSON.stringify({ email: user.email, link, emailed }), { httpOnly: true, sameSite: 'strict', maxAge: 300, path: '/admin/users' });
  redirect(`/admin/users/${id}?created=1`);
}

/** Public: complete an invite or reset with the one-time link. */
export async function setPasswordWithToken(formData: FormData) {
  const token = String(formData.get('token') ?? '');
  const password = String(formData.get('password') ?? '');
  const row = await findValidToken(token);
  if (!row) redirect('/set-password?error=invalid');
  if (password.length < 12) redirect(`/set-password?token=${encodeURIComponent(token)}&error=short`);
  await prisma.$transaction([
    prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await bcrypt.hash(password, 12) } }),
    prisma.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
  ]);
  await audit(row.userId, `user.password_set_${row.purpose.toLowerCase()}`, `user:${row.userId}`);
  redirect('/login?set=1');
}

/** Daily brief and weekly digest emails are chosen separately (`kind` = daily | weekly). */
export async function setEmailBriefs(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const on = formData.get('on') === '1';
  const weekly = formData.get('kind') === 'weekly';
  await prisma.user.update({ where: { id: user.id }, data: weekly ? { emailWeeklyBrief: on } : { emailBriefs: on } });
  await audit(user.id, weekly ? 'user.email_weekly_brief' : 'user.email_briefs', `user:${user.id}`, { on });
  revalidatePath('/settings', 'layout');
}

/** The last active admin cannot be demoted or disabled, so the platform always has someone to run it. */
async function isLastAdmin(id: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id }, select: { role: true, status: true } });
  if (u?.role !== 'ADMIN' || u.status !== 'ACTIVE') return false;
  return (await prisma.user.count({ where: { role: 'ADMIN', status: 'ACTIVE' } })) <= 1;
}

export async function setUserRole(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  if (id === admin.id) redirect(`/admin/users/${id}?error=selfRole`);
  const role = z.enum(['ANALYST', 'EDITOR', 'ADMIN']).parse(formData.get('role')) as Role;
  if (role !== 'ADMIN' && (await isLastAdmin(id))) redirect(`/admin/users/${id}?error=lastAdmin`);
  await prisma.user.update({ where: { id }, data: { role } });
  await audit(admin.id, 'user.role', `user:${id}`, { role });
  redirect(`/admin/users/${id}?saved=role`);
}

export async function setUserStatus(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  if (id === admin.id) redirect(`/admin/users/${id}?error=self`);
  const status = z.enum(['ACTIVE', 'DISABLED']).parse(formData.get('status'));
  if (status === 'DISABLED' && (await isLastAdmin(id))) redirect(`/admin/users/${id}?error=lastAdmin`);
  // requireAuth() checks the status on every request, so a deactivated member is signed out at once.
  await prisma.user.update({ where: { id }, data: { status } });
  await audit(admin.id, 'user.status', `user:${id}`, { status });
  redirect(`/admin/users/${id}?saved=${status === 'ACTIVE' ? 'activated' : 'deactivated'}`);
}

export async function setUserName(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const name = String(formData.get('name') ?? '').trim().slice(0, 80) || null;
  await prisma.user.update({ where: { id }, data: { name } });
  await audit(admin.id, 'user.name', `user:${id}`, { name });
  redirect(`/admin/users/${id}?saved=name`);
}

/**
 * Delete only an invite that was never accepted: such an account has done nothing, so nothing in
 * the record points to it. Anyone who has signed in is deactivated instead, which keeps the audit
 * log, comments and decisions attributable.
 */
export async function deleteInvite(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const u = await prisma.user.findUniqueOrThrow({ where: { id }, select: { email: true, passwordHash: true, lastLoginAt: true } });
  if (id === admin.id || u.passwordHash || u.lastLoginAt) redirect(`/admin/users/${id}?error=notInvite`);
  await prisma.user.delete({ where: { id } });
  await audit(admin.id, 'user.invite_delete', `user:${id}`, { email: u.email });
  redirect('/admin/users?saved=deleted');
}

// ------------------------------------------------------------------ knowledge base
const KbForm = z.object({
  title: z.string().trim().min(3),
  kind: z.enum(['PRIMARY', 'RECORD', 'SECONDARY', 'REFERENCE']),
  tier: z.coerce.number().int().min(1).max(3),
  citation: z.string().trim().optional(),
  rationale: z.string().trim().optional(),
});

export async function addKnowledge(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const f = KbForm.safeParse(Object.fromEntries(formData));
  if (!f.success) redirect('/knowledge?error=form');
  const url = String(formData.get('url') ?? '').trim() || null;
  let text = String(formData.get('text') ?? '').trim();
  const file = formData.get('file');
  if (file instanceof File && file.size > 0) {
    const res = await fetch(`${config.collectorUrl()}/extract-pdf`, { method: 'POST', body: Buffer.from(await file.arrayBuffer()), signal: AbortSignal.timeout(5 * 60_000) });
    const body = (await res.json()) as { item?: { text: string }; error?: string };
    if (!body.item?.text) redirect(`/knowledge?error=pdf&msg=${encodeURIComponent(body.error ?? 'no text in PDF')}`);
    text = body.item.text;
  }
  if (!url && !text) redirect('/knowledge?error=content');
  const doc = await prisma.kbDocument.create({
    data: { title: f.data.title, kind: f.data.kind, reliabilityTier: f.data.tier, citation: f.data.citation || null, tierRationale: f.data.rationale || null, url, text, addedById: user.id, status: 'PENDING' },
  });
  await enqueueKb({ documentId: doc.id });
  await audit(user.id, 'kb.add', `kb:${doc.id}`, { title: doc.title, url, kind: doc.kind });
  redirect(`/knowledge/${doc.id}`);
}

export async function reingestKnowledge(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  await prisma.kbDocument.update({ where: { id }, data: { status: 'PENDING', error: null } });
  await enqueueKb({ documentId: id });
  await audit(user.id, 'kb.reingest', `kb:${id}`);
  redirect(`/knowledge/${id}`);
}

// ------------------------------------------------------------------ drafts
/** "Redraft as…" (E144): the same kind again, in a register and with an instruction, revising an existing draft. */
export async function redraft(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const id = String(formData.get('id'));
  const d = await prisma.draft.findUniqueOrThrow({ where: { id }, select: { itemId: true, kind: true, lang: true } });
  const f = z.object({ tone: z.enum(['DIPLOMATIC', 'ACADEMIC', 'SOCIAL']).optional(), instruction: z.string().trim().max(600).optional() })
    .parse({ tone: formData.get('tone') || undefined, instruction: String(formData.get('instruction') ?? '') || undefined });
  if (!f.tone && !f.instruction) redirect(`/items/${d.itemId}?error=redraft`);
  const lang = (['ti', 'am', 'ar', 'en'] as const).find((l) => l === d.lang);
  await enqueueDraft({ itemId: d.itemId, kind: d.kind, userId: user.id, baseDraftId: id, tone: f.tone, instruction: f.instruction, lang });
  await audit(user.id, 'draft.redraft', `draft:${id}`, { tone: f.tone ?? null, instruction: !!f.instruction });
  const back = backTo(formData);
  redirect(back ? `${back}${back.includes('?') ? '&' : '?'}drafting=1` : `/items/${d.itemId}?drafting=1`);
}

export async function updateDraft(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const id = String(formData.get('id'));
  const draft = await prisma.draft.findUniqueOrThrow({ where: { id }, select: { itemId: true, status: true, body: true } });
  let status = z.enum(['DRAFT', 'APPROVED', 'USED', 'DISCARDED']).parse(formData.get('status'));
  const body = String(formData.get('body') ?? '').trim();
  const edited = !!body && body !== draft.body.trim();
  // Approval is an editor decision, and a non-editor's edit to approved text sends it back for
  // approval. Posting is not set here: a member records it as a response (recordResponse).
  if (status === 'USED' && draft.status !== 'USED') status = draft.status;
  if (status === 'APPROVED' && draft.status !== 'APPROVED') await requireAuth('EDITOR');
  if (edited && !hasRole(user.role, 'EDITOR') && (status === 'APPROVED' || status === 'USED')) status = 'DRAFT';
  // An edit's citation check runs in the background; until it reports, the card says so.
  await prisma.draft.update({ where: { id }, data: { status, updatedById: user.id, ...(edited ? { body, verifierReport: { checked: false, factual: 0, supported: 0, unsupported: [], pending: true } } : {}) } });
  if (edited) await enqueueDraftVerify({ draftId: id });
  await audit(user.id, 'draft.update', `draft:${id}`, { status, edited });
  if (status === 'APPROVED' && draft.status !== 'APPROVED') {
    // Any member may post it on the platform where it is needed: tell the team.
    const [members, it] = await Promise.all([
      prisma.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true } }),
      prisma.item.findUnique({ where: { id: draft.itemId }, select: { oneLiner: true, title: true } }),
    ]);
    await notify(members.map((m) => m.id), { type: 'DRAFT_APPROVED', title: 'A draft is approved and waiting to be posted', body: (it?.oneLiner || it?.title || '').slice(0, 200) || undefined, href: `/items/${draft.itemId}`, actorId: user.id });
  }
  revalidatePath(`/items/${draft.itemId}`);
  revalidatePath('/drafts');
}

// ------------------------------------------------------------------ claims
export async function updateClaim(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const status = z.enum(['OPEN', 'REBUTTED', 'MONITORING', 'DISMISSED']).parse(formData.get('status'));
  const v = String(formData.get('veracity') ?? '');
  const veracity = v ? z.enum(['SUPPORTED', 'REFUTED', 'MISLEADING', 'UNVERIFIED', 'NOT_A_CLAIM']).parse(v) : null;
  const note = String(formData.get('note') ?? '').trim() || null;
  const canonicalText = String(formData.get('canonicalText') ?? '').trim();
  await prisma.claim.update({
    where: { id },
    data: { status, note, ...(canonicalText ? { canonicalText } : {}), ...(veracity ? { veracity, veracitySetById: user.id } : { veracitySetById: null }) },
  });
  if (!veracity) await refreshClaim(id);
  await audit(user.id, 'claim.update', `claim:${id}`, { status, veracity, note });
  revalidatePath(`/claims/${id}`);
  revalidatePath('/claims');
}

// ------------------------------------------------------------------ human in the loop
export async function setPick(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const id = String(formData.get('id'));
  const p = String(formData.get('pick') ?? '');
  const pick = p ? z.enum(['MUST', 'CONSIDER']).parse(p) : null;
  const pickNote = String(formData.get('pickNote') ?? '').trim() || null;
  const it = await prisma.item.findUniqueOrThrow({ where: { id }, include: { source: { select: { tier: true } }, watchTopic: { select: { tag: true } } } });
  const s = score(it, it.source, { pick, watchTag: it.watchTopic?.tag });
  await prisma.item.update({ where: { id }, data: { pick, pickNote, pickedById: pick ? user.id : null, pickedAt: pick ? new Date() : null, score: s } });
  await audit(user.id, 'item.pick', `item:${id}`, { pick, pickNote });
  revalidatePath(`/items/${id}`);
}

export async function createWatchTopic(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const name = String(formData.get('name') ?? '').trim();
  const terms = String(formData.get('terms') ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  const tag = z.enum(['MUST', 'CONSIDER']).parse(formData.get('tag'));
  if (!name || !terms.length) redirect('/watch?error=form');
  const t = await prisma.watchTopic.create({ data: { userId: user.id, name, terms, tag } });
  await audit(user.id, 'watch.create', `watch:${t.id}`, { name, terms, tag });
  revalidatePath('/watch');
}

export async function toggleWatchTopic(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const id = String(formData.get('id'));
  const t = await prisma.watchTopic.findUniqueOrThrow({ where: { id } });
  if (t.userId !== user.id) await requireAuth('ADMIN');
  if (formData.get('delete')) {
    await prisma.watchTopic.delete({ where: { id } });
    await audit(user.id, 'watch.delete', `watch:${id}`);
  } else {
    await prisma.watchTopic.update({ where: { id }, data: { active: !t.active } });
    await audit(user.id, 'watch.toggle', `watch:${id}`, { active: !t.active });
  }
  revalidatePath('/watch');
}

// ------------------------------------------------------------------ evaluation
export async function runEvaluation() {
  const user = await requireAuth('ADMIN');
  await enqueueEval({ triggeredById: user.id });
  await audit(user.id, 'eval.run');
  redirect('/admin/eval?queued=1');
}

// ------------------------------------------------------------------ settings
export async function createApiToken(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const name = String(formData.get('name') ?? '').trim() || 'Browser extension';
  const token = await createToken(user.id, name);
  await audit(user.id, 'token.create', `user:${user.id}`, { name });
  (await cookies()).set('erena_token_flash', token, { httpOnly: true, sameSite: 'strict', maxAge: 120, path: '/capture' });
  redirect('/capture?token=1#extension');
}

/** A key for the erena MCP server (E169): editors and admins connect their own AI assistant. */
export async function createAssistantKey(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const name = String(formData.get('name') ?? '').trim().slice(0, 80) || 'AI assistant';
  const days = z.coerce.number().pipe(z.union(KEY_LIFETIMES.map((d) => z.literal(d)))).catch(90).parse(formData.get('days'));
  const token = await createToken(user.id, name, 'mcp', days);
  await audit(user.id, 'token.create', `user:${user.id}`, { name, scope: 'mcp', days });
  (await cookies()).set('erena_token_flash', token, { httpOnly: true, sameSite: 'strict', maxAge: 120, path: '/settings/ai-assistant' });
  redirect('/settings/ai-assistant?token=1');
}

export async function revokeApiToken(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const id = String(formData.get('id'));
  await prisma.apiToken.updateMany({ where: { id, userId: user.id }, data: { revokedAt: new Date() } });
  await audit(user.id, 'token.revoke', `token:${id}`);
  revalidatePath('/capture');
  revalidatePath('/settings/ai-assistant');
}

// ------------------------------------------------------------------ account security
export async function changePassword(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const current = String(formData.get('current') ?? '');
  const next = String(formData.get('next') ?? '');
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  if (!row.passwordHash || !(await bcrypt.compare(current, row.passwordHash))) redirect('/settings/security?pw=wrong');
  if (next.length < 12) redirect('/settings/security?pw=short');
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(next, 12) } });
  await audit(user.id, 'user.password_change', `user:${user.id}`);
  redirect('/settings/security?pw=ok');
}

/** Step 1: generate a secret (stored encrypted, not yet enabled). */
export async function startMfa() {
  const user = await requireAuth('ANALYST');
  await prisma.user.update({ where: { id: user.id }, data: { mfaSecret: encryptSecret(newSecret()), mfaEnabled: false } });
  redirect('/settings/security?mfa=setup');
}

/** Step 2: confirm with a code from the authenticator app. */
export async function confirmMfa(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { mfaSecret: true } });
  if (!row.mfaSecret || !verifyTotp(decryptSecret(row.mfaSecret), String(formData.get('code') ?? ''))) redirect('/settings/security?mfa=badcode');
  await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true } });
  await audit(user.id, 'user.mfa_enable', `user:${user.id}`);
  redirect('/settings/security?mfa=on');
}

export async function disableMfa(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { mfaSecret: true } });
  if (!row.mfaSecret || !verifyTotp(decryptSecret(row.mfaSecret), String(formData.get('code') ?? ''))) redirect('/settings/security?mfa=badcode');
  await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecret: null } });
  await audit(user.id, 'user.mfa_disable', `user:${user.id}`);
  redirect('/settings/security?mfa=off');
}

/** Admin: clear a user's two-factor (lost device). */
export async function resetUserMfa(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  await prisma.user.update({ where: { id }, data: { mfaEnabled: false, mfaSecret: null } });
  await audit(admin.id, 'user.mfa_reset', `user:${id}`);
  redirect(`/admin/users/${id}?saved=mfa`);
}

// ------------------------------------------------------------------ publishing
function slugify(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'fact-check';
}

/** Publish an approved draft to the public site (/p). Two-person rule: the approver cannot publish. */
export async function publishDraft(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('draftId'));
  const draft = await prisma.draft.findUniqueOrThrow({ where: { id }, include: { item: { include: { claimOccurrences: { include: { claim: true }, take: 1 } } } } });
  const back = `/items/${draft.itemId}`;
  if (draft.status !== 'APPROVED') redirect(`${back}?error=notApproved`);
  if ((await getSetting<boolean>('publish.twoPersonRule')) && draft.updatedById === user.id) redirect(`${back}?error=twoPerson`);
  const title = String(formData.get('title') ?? '').trim();
  const summary = String(formData.get('summary') ?? '').trim();
  if (title.length < 8 || summary.length < 20) redirect(`${back}?error=publishForm`);
  const claim = draft.item.claimOccurrences[0]?.claim ?? null;
  const verdictRaw = String(formData.get('verdict') ?? '');
  const verdict = verdictRaw ? z.enum(['REFUTED', 'MISLEADING', 'SUPPORTED', 'UNVERIFIED']).parse(verdictRaw) : null;
  let slug = slugify(title);
  if (await prisma.publication.findUnique({ where: { slug } })) slug = `${slug}-${randomBytes(3).toString('hex')}`;
  const pub = await prisma.publication.create({
    data: { slug, title, summary, body: draft.body, verdict, claimText: String(formData.get('claimText') ?? '').trim() || claim?.canonicalText || null, draftId: draft.id, itemId: draft.itemId, claimId: claim?.id, publishedById: user.id },
  });
  const publicUrl = `${config.appUrl()}/p/fact-checks/${slug}`;
  await prisma.draft.update({ where: { id }, data: { status: 'USED', usedUrl: publicUrl, updatedById: user.id } });
  if (claim) await prisma.claim.update({ where: { id: claim.id }, data: { status: 'REBUTTED' } });
  // Published verdicts become evidence for future drafts.
  await prisma.kbDocument.create({ data: { id: `verdict_${pub.id}`, title: `erena fact-check: ${title}`, kind: 'VERDICT', url: publicUrl, citation: `erena.fyi fact-check, ${new Date().toISOString().slice(0, 10)}`, reliabilityTier: 2, tierRationale: 'Published erena verdict, itself grounded in cited evidence.', text: `${title}\n\n${summary}\n\n${draft.body}`, status: 'PENDING', addedById: user.id } });
  await enqueueKb({ documentId: `verdict_${pub.id}` });
  await audit(user.id, 'publication.publish', `publication:${pub.id}`, { slug, draftId: id });
  redirect('/publications?published=1');
}

export async function correctPublication(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const note = String(formData.get('note') ?? '').trim();
  const retract = formData.get('retract') === '1';
  if (!note) redirect('/publications?error=note');
  const pub = await prisma.publication.findUniqueOrThrow({ where: { id } });
  const corrections = [{ at: new Date().toISOString(), note: retract ? `Retracted: ${note}` : note }, ...((pub.corrections as unknown[]) ?? [])];
  await prisma.publication.update({ where: { id }, data: { corrections: corrections as Prisma.InputJsonValue, ...(retract ? { status: 'RETRACTED' } : {}) } });
  if (retract) await prisma.kbDocument.updateMany({ where: { id: `verdict_${id}` }, data: { status: 'FAILED', error: 'publication retracted' } });
  await audit(user.id, retract ? 'publication.retract' : 'publication.correct', `publication:${id}`, { note });
  revalidatePath('/publications');
  revalidatePath(`/p/fact-checks/${pub.slug}`);
}

// ------------------------------------------------------------------ network analysis
export async function reviewCluster(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const status = z.enum(['CONFIRMED', 'DISMISSED', 'PROPOSED']).parse(formData.get('status'));
  const note = String(formData.get('note') ?? '').trim() || null;
  const c = await prisma.coordinationCluster.findUniqueOrThrow({ where: { id } });
  await prisma.coordinationCluster.update({ where: { id }, data: { status, note: note ?? c.note, reviewedBy: [...new Set([...c.reviewedBy, user.id])] } });
  await audit(user.id, `cluster.${status.toLowerCase()}`, `cluster:${id}`, { note });
  revalidatePath('/network');
}

/** Flags need two different editors to become active (docs/ARCHITECTURE.md §6.2). */
export async function reviewFlag(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const decision = z.enum(['approve', 'clear', 'renew']).parse(formData.get('decision'));
  const note = String(formData.get('note') ?? '').trim() || null;
  const f = await prisma.accountFlag.findUniqueOrThrow({ where: { id } });
  if (decision === 'clear') {
    await prisma.accountFlag.update({ where: { id }, data: { status: 'CLEARED', note: note ?? f.note } });
  } else if (decision === 'renew') {
    await prisma.accountFlag.update({ where: { id }, data: { status: 'PROPOSED', approvals: [user.id], reviewBy: new Date(Date.now() + 90 * 86_400_000), note: note ?? f.note } });
  } else {
    const approvals = [...new Set([...f.approvals, user.id])];
    await prisma.accountFlag.update({ where: { id }, data: { approvals, status: approvals.length >= 2 ? 'ACTIVE' : 'PROPOSED', note: note ?? f.note } });
  }
  await audit(user.id, `flag.${decision}`, `flag:${id}`, { note });
  revalidatePath('/network');
}

export async function runNetworkAnalysis() {
  const user = await requireAuth('EDITOR');
  await queue(QUEUES.scheduler).add('network', { userId: user.id }, { attempts: 1 });
  await audit(user.id, 'network.run');
  redirect('/network?queued=1');
}

// ------------------------------------------------------------------ community directory (opt-in)
const JoinForm = z.object({
  displayName: z.string().trim().min(2).max(80),
  field: z.string().trim().min(2).max(120),
  location: z.string().trim().max(80).optional(),
  bio: z.string().trim().max(600).optional(),
  link: z.union([z.url(), z.literal('')]).optional(),
  contactEmail: z.email(),
});

/** Public: join the directory. Consent is required; a private removal link is shown (and emailed). */
export async function joinCommunity(formData: FormData) {
  if (!(await getSetting<boolean>('community.enabled'))) redirect('/p');
  const h = await headers();
  if (!(await hit(`community:${clientIp({ headers: h })}`, { limit: 10, windowSec: 3600 }))) redirect('/p/community?error=rate');
  if (formData.get('consent') !== 'yes') redirect('/p/community?error=consent');
  const f = JoinForm.safeParse(Object.fromEntries(formData));
  if (!f.success) redirect('/p/community?error=form');
  const token = randomBytes(24).toString('base64url');
  await prisma.communityMember.create({
    data: { ...f.data, location: f.data.location || null, bio: f.data.bio || null, link: f.data.link || null, contactEmail: f.data.contactEmail.toLowerCase(), contactVisible: formData.get('contactVisible') === 'yes', consentAt: new Date(), removalTokenHash: hashToken(token) },
  });
  const removeUrl = `${config.appUrl()}/p/community/remove?token=${token}`;
  await sendEmail(f.data.contactEmail, 'Your erena.fyi community directory entry', `Thank you for joining. Your entry will appear once it is reviewed.\n\nTo remove yourself at any time (this deletes your entry completely): ${removeUrl}`);
  (await cookies()).set('erena_remove_link', removeUrl, { httpOnly: true, sameSite: 'strict', maxAge: 600, path: '/p/community' });
  redirect('/p/community?joined=1');
}

/** Public: self-removal deletes the entry outright (no soft delete). */
export async function removeCommunityMember(formData: FormData) {
  const token = String(formData.get('token') ?? '');
  const deleted = token ? await prisma.communityMember.deleteMany({ where: { removalTokenHash: hashToken(token) } }) : { count: 0 };
  redirect(`/p/community/remove?done=${deleted.count ? '1' : '0'}`);
}

export async function reviewCommunityMember(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const decision = z.enum(['approve', 'remove']).parse(formData.get('decision'));
  if (decision === 'approve') await prisma.communityMember.update({ where: { id }, data: { status: 'APPROVED' } });
  else await prisma.communityMember.delete({ where: { id } });
  await audit(admin.id, `community.${decision}`, `community:${id}`);
  revalidatePath('/community');
  revalidatePath('/admin/community');
}

// ------------------------------------------------------------------ platform configuration
export async function saveConfig(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const group = configGroupById(String(formData.get('group') ?? ''))?.id;
  if (!group) redirect('/admin/config');
  const models = await availableModels();
  const defs = SETTINGS.filter((d) => d.group === group);
  const values: Record<string, string | boolean> = {};
  try {
    for (const d of defs) values[d.key] = validate(d, formData.get(d.key), models);
  } catch (e) {
    redirect(`/admin/config/${group.toLowerCase()}?error=${encodeURIComponent((e as Error).message)}`);
  }
  await saveSettings(values, admin.id);
  await audit(admin.id, 'config.update', `config:${group}`, values);
  redirect(`/admin/config/${group.toLowerCase()}?saved=1`);
}

export async function resetConfig(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = String(formData.get('key'));
  await resetSetting(key);
  if (key.startsWith('schedule.')) await applyBriefSchedules();
  await audit(admin.id, 'config.reset', `config:${key}`);
  const group = configGroupById(String(formData.get('group') ?? ''));
  redirect(`/admin/config/${group?.slug ?? 'models'}?saved=reset`);
}

export async function updateProfile(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const name = String(formData.get('name') ?? '').trim().slice(0, 80) || null;
  await prisma.user.update({ where: { id: user.id }, data: { name } });
  await audit(user.id, 'user.profile', `user:${user.id}`, { name });
  redirect('/settings/profile?saved=1');
}

/** Built-in topics (matched to items' triage topics) plus up to 10 of a member's own (matched to the item's wording). */
export async function updateExpertise(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const known = new Set<string>(TOPICS);
  const own = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, 40);
  const picked = formData.getAll('expertise').map(String).map((t) => (known.has(t) ? t : own(t))).filter(Boolean);
  const added = own(String(formData.get('add') ?? ''));
  const all = [...new Set([...picked, ...(added ? [added] : [])])];
  if (all.filter((t) => !known.has(t)).length > 10) redirect(`/settings/profile?error=${encodeURIComponent('Up to 10 topics of your own.')}`);
  await prisma.user.update({ where: { id: user.id }, data: { expertise: all } });
  await audit(user.id, 'user.expertise', `user:${user.id}`, { expertise: all });
  redirect('/settings/profile?saved=expertise');
}

/** Date & time preferences: a timezone (empty: the browser's), a date format and a clock. */
export async function updateDatePrefs(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const f = z.object({
    timezone: z.string().trim().max(64).optional(),
    dateFormat: z.enum(['iso', 'eu', 'us']),
    timeFormat: z.enum(['24', '12']),
  }).parse({ timezone: String(formData.get('timezone') ?? '') || undefined, dateFormat: formData.get('dateFormat'), timeFormat: formData.get('timeFormat') });
  const timezone = f.timezone ? validTimeZone(f.timezone) : null;
  if (f.timezone && !timezone) redirect(`/settings/profile?error=${encodeURIComponent('That timezone is not recognised.')}`);
  await prisma.user.update({ where: { id: user.id }, data: { timezone, dateFormat: f.dateFormat, timeFormat: f.timeFormat } });
  await audit(user.id, 'user.datePrefs', `user:${user.id}`, { timezone, dateFormat: f.dateFormat, timeFormat: f.timeFormat });
  // The layouts hand these preferences to every page: render them again, not just this page.
  revalidatePath('/', 'layout');
  redirect('/settings/profile?saved=datetime');
}

// ------------------------------------------------------------------ collaboration (E121–E123)
const CommentInput = z.object({
  itemId: z.string().min(1).max(40),
  parentId: z.string().max(40).optional(),
  body: z.string().trim().min(1).max(5000),
});

export async function addComment(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const input = CommentInput.parse({ itemId: formData.get('itemId'), parentId: formData.get('parentId') || undefined, body: formData.get('body') });
  const item = await prisma.item.findUniqueOrThrow({ where: { id: input.itemId }, select: { id: true, title: true, oneLiner: true } });
  // A reply hangs off the thread's first comment, so threads stay one level deep.
  const parent = input.parentId ? await prisma.comment.findFirst({ where: { id: input.parentId, itemId: item.id }, select: { id: true, parentId: true } }) : null;
  const followers = await itemFollowers(item.id);
  const c = await prisma.comment.create({ data: { itemId: item.id, authorId: user.id, parentId: parent ? (parent.parentId ?? parent.id) : null, body: input.body } });
  await audit(user.id, 'comment.create', `comment:${c.id}`, { itemId: item.id, parentId: c.parentId });
  const href = `/items/${item.id}#c-${c.id}`;
  const about = crumbTitle(item.title || item.oneLiner || 'an item');
  const who = user.name ?? user.email;
  const mentioned = mentionedIds(input.body);
  const excerpt = plainMentions(input.body);
  await notify(mentioned, { type: 'MENTION', title: `${who} mentioned you on “${about}”`, body: excerpt, href, actorId: user.id });
  await notify(followers.filter((f) => !mentioned.includes(f)), { type: 'COMMENT', title: `${who} commented on “${about}”`, body: excerpt, href, actorId: user.id });
  revalidatePath(`/items/${item.id}`);
}

export async function deleteComment(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const id = String(formData.get('id'));
  const c = await prisma.comment.findUniqueOrThrow({ where: { id }, select: { authorId: true, itemId: true } });
  if (c.authorId !== user.id && user.role !== 'ADMIN') redirect(`/items/${c.itemId}?error=notYours`);
  await prisma.comment.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit(user.id, 'comment.delete', `comment:${id}`, { itemId: c.itemId });
  revalidatePath(`/items/${c.itemId}`);
}

export async function assignItem(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const itemId = String(formData.get('itemId'));
  const userId = String(formData.get('userId'));
  const [item, assignee] = await Promise.all([
    prisma.item.findUniqueOrThrow({ where: { id: itemId }, select: { title: true, oneLiner: true } }),
    prisma.user.findFirst({ where: { id: userId, status: 'ACTIVE' }, select: { id: true } }),
  ]);
  if (!assignee) redirect(`/items/${itemId}?error=assignee`);
  await prisma.itemAssignee.upsert({ where: { itemId_userId: { itemId, userId } }, create: { itemId, userId, assignedById: user.id }, update: {} });
  await audit(user.id, 'item.assign', `item:${itemId}`, { userId });
  const about = crumbTitle(item.title || item.oneLiner || 'an item');
  await notify([userId], { type: 'ASSIGNED', title: userId === user.id ? `You took “${about}”` : `${user.name ?? user.email} asked you to look at “${about}”`, href: `/items/${itemId}`, actorId: user.id });
  revalidatePath(`/items/${itemId}`);
}

export async function unassignItem(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const itemId = String(formData.get('itemId'));
  const userId = String(formData.get('userId'));
  await prisma.itemAssignee.deleteMany({ where: { itemId, userId } });
  await audit(user.id, 'item.unassign', `item:${itemId}`, { userId });
  revalidatePath(`/items/${itemId}`);
}

export async function markNotificationsRead(formData: FormData) {
  const user = await requireAuth();
  const id = String(formData.get('id') ?? '') || null;
  const r = await prisma.notification.updateMany({ where: { userId: user.id, readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } });
  await audit(user.id, 'notifications.read', `user:${user.id}`, { id, count: r.count });
  invalidateShellCache();
  revalidatePath('/', 'layout');
}

export async function setEmailNotifications(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const on = formData.get('on') === '1';
  await prisma.user.update({ where: { id: user.id }, data: { emailNotifications: on } });
  await audit(user.id, 'user.email_notifications', `user:${user.id}`, { on });
  revalidatePath('/settings', 'layout');
}

function crumbTitle(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 70 ? `${t.slice(0, 69)}…` : t;
}

// ------------------------------------------------------------------ agent fact-checks (E128, E196)
/**
 * An editor accepts the agent's proposed verdict, or confirms one it applied on its own: it
 * becomes the item's verdict and its claims', route() re-decides the action, and the agent drafts
 * if a rebuttal is now due (lib/pipeline/fact-check.ts applyFactCheck).
 */
export async function acceptFactCheck(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const note = String(formData.get('note') ?? '').trim().slice(0, 1000) || null;
  const fc = await prisma.factCheck.findUniqueOrThrow({ where: { id }, select: { itemId: true, status: true } });
  if (fc.status === 'PROPOSED' || fc.status === 'APPLIED') await applyFactCheck(id, { id: user.id, name: user.name, email: user.email }, note);
  revalidatePath(`/items/${fc.itemId}`);
  revalidatePath('/queue', 'layout');
}

/** Reject a proposed verdict (nothing changes), or overturn one the agent applied (the item is unverified again). */
export async function rejectFactCheck(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const note = String(formData.get('note') ?? '').trim().slice(0, 1000) || null;
  const current = await prisma.factCheck.findUniqueOrThrow({ where: { id }, select: { itemId: true, status: true } });
  if (current.status === 'APPLIED') {
    await overturnFactCheck(id, { id: user.id }, note);
  } else if (current.status === 'PROPOSED') {
    await prisma.factCheck.update({ where: { id }, data: { status: 'REJECTED', reviewedById: user.id, reviewedAt: new Date(), reviewNote: note } });
    await audit(user.id, 'factcheck.reject', `factcheck:${id}`, { itemId: current.itemId, note });
  }
  revalidatePath(`/items/${current.itemId}`);
  revalidatePath('/queue', 'layout');
}

export async function requestFactCheck(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const itemId = String(formData.get('id'));
  const queued = await proposeFactCheck(itemId, { force: true });
  await audit(user.id, 'factcheck.request', `item:${itemId}`, { queued });
  redirect(`/items/${itemId}?checking=${queued ? 1 : 0}#fact-check`);
}

// ------------------------------------------------------------------ prompts (Admin → Prompts)
export async function savePrompt(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = String(formData.get('key') ?? '');
  const def = promptDef(key);
  if (!def) redirect('/admin/prompts');
  const back = `/admin/prompts/${encodeURIComponent(key)}`;
  const template = String(formData.get('template') ?? '').replace(/\r\n/g, '\n').trim();
  const problem = checkOverride(def, template);
  if (problem) redirect(`${back}?error=${encodeURIComponent(problem)}`);
  // Saving the code default is a reset, so the prompt keeps following code updates.
  if (template === def.template.trim()) {
    await prisma.promptOverride.deleteMany({ where: { key } });
  } else {
    await prisma.promptOverride.upsert({ where: { key }, create: { key, template, updatedById: admin.id }, update: { template, updatedById: admin.id } });
  }
  clearPromptCache();
  await audit(admin.id, 'prompt.save', `prompt:${key}`, { chars: template.length, reset: template === def.template.trim() });
  // A gated prompt is measured straight away: both release gates must still pass.
  if (def.gated) await enqueueEval({ triggeredById: admin.id });
  redirect(`${back}?saved=${def.gated ? 'eval' : '1'}`);
}

export async function resetPrompt(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = String(formData.get('key') ?? '');
  const def = promptDef(key);
  if (!def) redirect('/admin/prompts');
  await prisma.promptOverride.deleteMany({ where: { key } });
  clearPromptCache();
  await audit(admin.id, 'prompt.reset', `prompt:${key}`);
  if (def.gated) await enqueueEval({ triggeredById: admin.id });
  redirect(`/admin/prompts/${encodeURIComponent(key)}?saved=${def.gated ? 'eval' : 'reset'}`);
}

// ------------------------------------------------------------------ schedules (Admin → Schedules)
export async function saveSchedule(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = z.enum(['brief-daily', 'brief-weekly']).parse(formData.get('key'));
  const back = formData.get('back') === '/admin/config/briefs' ? '/admin/config/briefs' : '/admin/schedules';
  const setting = key === 'brief-daily' ? 'schedule.dailyBrief' : 'schedule.weeklyBrief';
  let cron: string;
  try {
    const custom = String(formData.get('cron') ?? '').trim();
    cron = custom || simpleCron(String(formData.get('time') ?? ''), key === 'brief-weekly' ? Number(formData.get('weekday')) : undefined);
    const def = SETTINGS.find((d) => d.key === setting)!;
    validate(def, cron, []);
  } catch (e) {
    redirect(`${back}?error=${encodeURIComponent((e as Error).message)}`);
  }
  await saveSettings({ [setting]: cron }, admin.id);
  await applyBriefSchedules();
  await audit(admin.id, 'schedule.save', `schedule:${key}`, { cron });
  redirect(`${back}?saved=1`);
}

/** Run a scheduled job once now. Briefs run outside the schedule are not emailed. */
export async function runSchedule(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = z.enum(['tick', 'network', 'brief-daily', 'brief-weekly']).parse(formData.get('key'));
  if (key === 'brief-daily' || key === 'brief-weekly') await enqueueBrief({ kind: key === 'brief-daily' ? 'DAILY' : 'WEEKLY' });
  else await queue(QUEUES.scheduler).add(key, {}, { jobId: `${key}-manual-${Date.now()}` });
  await audit(admin.id, 'schedule.run', `schedule:${key}`);
  redirect(`/admin/schedules?ran=${key}`);
}

// ------------------------------------------------------------------ profile photo (Settings → Profile)
export async function uploadPhoto(formData: FormData) {
  const user = await requireAuth('ANALYST');
  const file = formData.get('photo') as File | null;
  const problem = photoProblem(file);
  if (problem) redirect(`/settings/profile?photoError=${encodeURIComponent(problem)}`);
  let processed: { large: Buffer; small: Buffer };
  try {
    processed = await processPhoto(Buffer.from(await file!.arrayBuffer()));
  } catch {
    redirect(`/settings/profile?photoError=${encodeURIComponent('That file could not be read as an image.')}`);
  }
  const large = new Uint8Array(processed.large);
  const small = new Uint8Array(processed.small);
  await prisma.$transaction([
    prisma.userPhoto.upsert({ where: { userId: user.id }, create: { userId: user.id, large, small }, update: { large, small } }),
    prisma.user.update({ where: { id: user.id }, data: { image: photoUrl(user.id) } }),
  ]);
  await audit(user.id, 'user.photo_set', `user:${user.id}`);
  revalidatePath('/', 'layout');
}

export async function removePhoto() {
  const user = await requireAuth('ANALYST');
  await prisma.$transaction([
    prisma.userPhoto.deleteMany({ where: { userId: user.id } }),
    prisma.user.update({ where: { id: user.id }, data: { image: null } }),
  ]);
  await audit(user.id, 'user.photo_remove', `user:${user.id}`);
  revalidatePath('/', 'layout');
}

/** Rebuild a past brief for the same period, e.g. one that went out without its summary. Not emailed. */
export async function regenerateBrief(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const b = await prisma.brief.findUniqueOrThrow({ where: { id }, select: { kind: true, createdAt: true, date: true, archive: true } });
  // A live brief covers the period up to when it was built; an archive digest ends with its date.
  await enqueueBriefRegenerate(id, b.archive ? { kind: b.kind, date: archiveEnd(b.date).toISOString(), archive: true } : { kind: b.kind, date: b.createdAt.toISOString() });
  await audit(admin.id, 'brief.regenerate', `brief:${id}`);
  redirect(`/briefs/${id}`);
}

// ------------------------------------------------------------------ extended community (E142)
const SubscriberChoice = z.object({ daily: z.boolean(), weekly: z.boolean() }).refine((c) => c.daily || c.weekly);

/** Where a subscriber action returns: the list it came from, with its tab, search and page. */
function subscribersBack(formData: FormData, extra: Record<string, string> = {}) {
  const back = String(formData.get('back') ?? '');
  const base = back.startsWith('/subscribers') || back.startsWith('/admin/subscribers') ? back : '/subscribers';
  const u = new URL(base, 'http://x');
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  return `${u.pathname}${u.search}`;
}

const NewSubscriber = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  name: z.string().trim().max(120).optional(),
  affiliation: z.string().trim().max(200).optional(),
});

/**
 * Editors add people by email (E150); each gets an invitation and is subscribed only once they
 * confirm. One person through the form, or several pasted at once.
 */
export async function addSubscriber(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const choice = SubscriberChoice.safeParse({ daily: formData.get('daily') === 'on', weekly: formData.get('weekly') === 'on' });
  if (!choice.success) redirect(subscribersBack(formData, { error: 'choice' }));
  const inviter = user.name || user.email;
  const bulk = String(formData.get('list') ?? '').trim();
  const people = bulk
    ? parseSubscriberList(bulk.slice(0, 50_000))
    : (() => {
      const one = NewSubscriber.safeParse({ email: formData.get('email'), name: String(formData.get('name') ?? '') || undefined, affiliation: String(formData.get('affiliation') ?? '') || undefined });
      return one.success ? { people: [{ email: one.data.email, name: one.data.name ?? null, affiliation: one.data.affiliation ?? null }], invalid: [] } : { people: [], invalid: [String(formData.get('email') ?? '')] };
    })();
  if (!people.people.length) redirect(subscribersBack(formData, { error: people.invalid.length ? 'invalid' : 'empty' }));
  const known = new Set((await prisma.subscriber.findMany({ where: { email: { in: people.people.map((p) => p.email) } }, select: { email: true } })).map((s) => s.email));
  let added = 0;
  for (const p of people.people.filter((p) => !known.has(p.email))) {
    const s = await prisma.subscriber.create({ data: { email: p.email, name: p.name, affiliation: 'affiliation' in p ? (p.affiliation as string | null) : null, ...choice.data, token: newSubscriberToken(), invitedById: user.id } });
    await enqueueCommunity({ kind: 'invite', subscriberId: s.id, inviter });
    await audit(user.id, 'subscriber.add', `subscriber:${s.id}`, { email: s.email, daily: s.daily, weekly: s.weekly });
    added++;
  }
  redirect(subscribersBack(formData, { added: String(added), skipped: String(known.size), invalid: String(people.invalid.length) }));
}

/**
 * Change one subscriber. Editors: the briefs they get, resend an invitation, disable (stop the
 * emails) and enable again. Deleting the entry is for admins, after review.
 */
export async function updateSubscriber(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const op = z.enum(['daily', 'weekly', 'resend', 'disable', 'enable', 'remove']).parse(formData.get('op'));
  const s = await prisma.subscriber.findUniqueOrThrow({ where: { id } });
  if (op === 'remove') {
    await requireAuth('ADMIN');
    await prisma.subscriber.delete({ where: { id } }); // their address leaves the system
    await audit(user.id, 'subscriber.remove', undefined, { id, email: s.email, status: s.status });
    revalidatePath('/subscribers');
    redirect(subscribersBack(formData, { removed: s.email }));
  }
  if (op === 'resend') {
    if (s.status !== 'INVITED') redirect(subscribersBack(formData));
    await enqueueCommunity({ kind: 'invite', subscriberId: id, inviter: user.name || user.email });
  } else if (op === 'disable') {
    if (s.status === 'DISABLED') redirect(subscribersBack(formData));
    await prisma.subscriber.update({ where: { id }, data: { status: 'DISABLED', disabledById: user.id, disabledAt: new Date() } });
  } else if (op === 'enable') {
    if (s.status !== 'DISABLED') redirect(subscribersBack(formData));
    // Someone who had confirmed gets the emails again at once; anyone else is invited again.
    const status = s.confirmedAt && !s.unsubscribedAt ? 'ACTIVE' : 'INVITED';
    await prisma.subscriber.update({ where: { id }, data: { status, disabledById: null, disabledAt: null } });
    if (status === 'INVITED') await enqueueCommunity({ kind: 'invite', subscriberId: id, inviter: user.name || user.email });
  } else {
    const next = { daily: s.daily, weekly: s.weekly, [op]: !s[op] };
    if (!next.daily && !next.weekly) redirect(subscribersBack(formData, { error: 'choice' }));
    await prisma.subscriber.update({ where: { id }, data: { [op]: next[op] } });
  }
  await audit(user.id, `subscriber.${op}`, `subscriber:${id}`, { email: s.email });
  revalidatePath('/subscribers');
  redirect(subscribersBack(formData));
}

/** Public, from the invitation: the person confirms with a button (mail scanners only open links). */
export async function confirmSubscription(formData: FormData) {
  const t = String(formData.get('t') ?? '');
  const s = await setSubscription(t, 'confirm');
  if (s) await audit(null, 'subscriber.confirm', `subscriber:${s.id}`);
  redirect(`/subscribe/confirm?t=${encodeURIComponent(t)}&done=1`);
}

export async function leaveSubscription(formData: FormData) {
  const u = String(formData.get('u') ?? '');
  if (u) {
    const kind = formData.get('k') === 'weekly' ? 'weekly' : 'daily';
    const user = await leaveMemberBriefs(u, kind);
    if (user) await audit(user.id, kind === 'daily' ? 'user.email_briefs' : 'user.email_weekly_brief', `user:${user.id}`, { on: false, via: 'unsubscribe link' });
    redirect(`/subscribe/leave?u=${encodeURIComponent(u)}&k=${kind}&done=1`);
  }
  const t = String(formData.get('t') ?? '');
  const s = await setSubscription(t, 'leave');
  if (s) await audit(null, 'subscriber.leave', `subscriber:${s.id}`);
  redirect(`/subscribe/leave?t=${encodeURIComponent(t)}&done=1`);
}

/** Editors curate a brief before it reaches the community; an edit clears an earlier approval. */
export async function saveBrief(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const markdown = String(formData.get('markdown') ?? '').trim();
  const b = await prisma.brief.findUniqueOrThrow({ where: { id }, select: { markdown: true, communitySentAt: true } });
  if (b.communitySentAt) redirect(`/briefs/${id}?error=sent`);
  if (markdown.length < 20 || markdown.length > 200_000) redirect(`/briefs/${id}?error=empty`);
  if (markdown !== b.markdown.trim()) {
    await prisma.brief.update({ where: { id }, data: { markdown, editedById: user.id, editedAt: new Date(), approvedById: null, approvedAt: null } });
    await audit(user.id, 'brief.edit', `brief:${id}`);
    // Its recording now reads old text: delete it (the worker owns the audio volume).
    await enqueueSpeech({ kind: 'prune', briefId: id }).catch(() => {}); // the daily sweep catches a miss
  }
  redirect(`/briefs/${id}`);
}

// ------------------------------------------------------------------ articles (E209)

const ArticleForm = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(3, 'The title is too short.').max(300),
  dek: z.string().trim().max(600),
  authors: z.string().trim().max(500),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.'),
  canonicalUrl: z.union([z.literal(''), z.string().trim().url('The address where it is also published is not a valid URL.')]),
  topics: z.string().trim().max(500),
  items: z.string().trim().max(1000),
  imageCaption: z.string().trim().max(600),
  imageCredit: z.string().trim().max(300),
  markdown: z.string().trim().min(20, 'The article cannot be empty.').max(400_000),
});
const csv = (s: string) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))];

/** Save an editor's changes. From now on the platform's text wins over the repository file, and an earlier approval no longer covers it. */
export async function saveArticle(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const parsed = ArticleForm.safeParse(Object.fromEntries(['id', 'title', 'dek', 'authors', 'date', 'canonicalUrl', 'topics', 'items', 'imageCaption', 'imageCredit', 'markdown'].map((k) => [k, String(formData.get(k) ?? '')])));
  const id = String(formData.get('id') ?? '');
  if (!parsed.success) redirect(`/articles/${id}?edit=1&error=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Check the fields.')}`);
  const f = parsed.data;
  const before = await prisma.article.findUniqueOrThrow({ where: { id }, select: { title: true, dek: true, authors: true, date: true, canonicalUrl: true, topics: true, itemIds: true, imageCaption: true, imageCredit: true, markdown: true } });
  const data = {
    title: f.title, dek: f.dek || null, authors: csv(f.authors), date: new Date(`${f.date}T00:00:00Z`), canonicalUrl: f.canonicalUrl || null,
    topics: csv(f.topics), itemIds: csv(f.items), imageCaption: f.imageCaption || null, imageCredit: f.imageCredit || null, markdown: f.markdown,
  };
  const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => JSON.stringify(data[k]) !== JSON.stringify(before[k]));
  if (changed.length) {
    await prisma.article.update({ where: { id }, data: { ...data, editedById: user.id, editedAt: new Date(), status: 'DRAFT', approvedById: null, approvedAt: null } });
    await audit(user.id, 'article.edit', `article:${id}`, { fields: changed });
    // Its recording now reads old text: delete it (the worker owns the audio volume).
    if (changed.some((k) => k === 'title' || k === 'authors' || k === 'markdown')) await enqueueSpeech({ kind: 'article-prune', articleId: id }).catch(() => {}); // the audio clean-up catches a miss
  }
  redirect(`/articles/${id}${changed.length ? '?saved=1' : ''}`);
}

/** Approve an article for distribution (two-person rule: not whoever edited it last). */
export async function approveArticle(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const a = await prisma.article.findUniqueOrThrow({ where: { id }, select: { editedById: true, status: true } });
  if (a.status === 'APPROVED') redirect(`/articles/${id}`);
  if ((await getSetting<boolean>('publish.twoPersonRule')) && a.editedById === user.id) redirect(`/articles/${id}?error=twoPerson`);
  const { count } = await prisma.article.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'APPROVED', approvedById: user.id, approvedAt: new Date() } });
  if (count) await audit(user.id, 'article.approve', `article:${id}`);
  redirect(`/articles/${id}?approved=1`);
}

/** Check every link the article cites (editors); the result stays on the article. */
export async function checkArticleLinks(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  if (!(await hit(`article-links:${user.id}`, { limit: 30, windowSec: 60 * 60 }))) redirect(`/articles/${id}?error=${encodeURIComponent('Too many link checks. Try again in an hour.')}`);
  const report = await checkLinks(id);
  await audit(user.id, 'article.check_links', `article:${id}`, { links: report.results.length, broken: report.results.filter((r) => r.ok === false).length });
  redirect(`/articles/${id}#links`);
}

/** Replace the article with its repository copy (editors): it follows the file again from then on. */
export async function takeArticleRepoCopy(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  if (!(await takeRepoCopy(id))) redirect(`/articles/${id}?error=${encodeURIComponent('The repository copy is no longer available.')}`);
  await audit(user.id, 'article.take_repo', `article:${id}`);
  await enqueueSpeech({ kind: 'article-prune', articleId: id }).catch(() => {});
  redirect(`/articles/${id}?saved=1`);
}

/** Add an image to an article (editors): re-encoded, then placed in the text as ![Caption](figures/<name>). */
export async function uploadArticleFigure(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const file = formData.get('file') as File | null;
  const back = (q: string) => redirect(`/articles/${id}?${q}#figures`);
  const problem = figureProblem(file);
  if (problem) back(`error=${encodeURIComponent(problem)}`);
  const wanted = String(formData.get('name') ?? '').trim();
  const name = figureName(wanted ? `${wanted.replace(/\.[a-z]+$/i, '')}${file!.name.match(/\.[a-z]+$/i)?.[0] ?? '.png'}` : file!.name);
  if (await prisma.articleFigure.findUnique({ where: { articleId_name: { articleId: id, name } }, select: { id: true } })) back(`error=${encodeURIComponent(`A figure named ${name} already exists. Remove it first or choose another name.`)}`);
  let img: Awaited<ReturnType<typeof processFigure>>;
  try {
    img = await processFigure(Buffer.from(await file!.arrayBuffer()));
  } catch {
    back(`error=${encodeURIComponent('That file could not be read as an image.')}`);
  }
  await prisma.articleFigure.create({ data: { articleId: id, name, ...img!, source: 'upload' } });
  await audit(user.id, 'article.figure_add', `article:${id}`, { name, bytes: img!.bytes });
  back(`figure=${encodeURIComponent(name)}`);
}

/** Remove a figure (editors), unless the article or its published version still shows it. */
export async function deleteArticleFigure(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const name = String(formData.get('name'));
  const a = await prisma.article.findUniqueOrThrow({ where: { id }, select: { markdown: true, imageName: true, published: true } });
  const inUse = a.imageName === name || placedFigures(a.markdown).includes(name) || (!!a.published && publishedFigureNames(a.published as PublishedArticle).includes(name));
  if (inUse) redirect(`/articles/${id}?error=${encodeURIComponent(`${name} is shown in the article or its published version: take it out of the text first.`)}#figures`);
  await prisma.articleFigure.deleteMany({ where: { articleId: id, name } });
  await audit(user.id, 'article.figure_remove', `article:${id}`, { name });
  redirect(`/articles/${id}#figures`);
}

/** Choose the featured figure, or none (editors). It is part of the article, so an earlier approval no longer covers it. */
export async function setArticleFeatured(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const name = String(formData.get('name') ?? '') || null;
  if (name && !(await prisma.articleFigure.findUnique({ where: { articleId_name: { articleId: id, name } }, select: { id: true } }))) redirect(`/articles/${id}#figures`);
  await prisma.article.update({ where: { id }, data: { imageName: name, editedById: user.id, editedAt: new Date(), status: 'DRAFT', approvedById: null, approvedAt: null } });
  await audit(user.id, 'article.featured', `article:${id}`, { name });
  redirect(`/articles/${id}?saved=1#figures`);
}

/**
 * Publish an approved article on the public site, or publish its approved update (editors).
 * Two-person rule: not whoever approved it. An update is logged publicly with its note.
 */
export async function publishArticle(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const note = String(formData.get('note') ?? '').trim().slice(0, 1000);
  const fail = (msg: string) => redirect(`/articles/${id}?error=${encodeURIComponent(msg)}`);
  if (!(await getSetting<boolean>('public.siteEnabled'))) fail('The public site is off.');
  const a = await prisma.article.findUniqueOrThrow({ where: { id } });
  if (a.status !== 'APPROVED') fail('Only an approved article can be published.');
  if ((await getSetting<boolean>('publish.twoPersonRule')) && a.approvedById === user.id) fail('You approved this article, so another editor publishes it (two-person rule).');
  const snapshot = snapshotOf(a);
  const needed = publishedFigureNames(snapshot);
  const present = new Set((await prisma.articleFigure.findMany({ where: { articleId: id, name: { in: needed } }, select: { name: true } })).map((f) => f.name));
  const missing = needed.filter((n) => !present.has(n));
  if (missing.length) fail(`These figures are missing: ${missing.join(', ')}. Add them or take them out of the text.`);
  const update = !!a.publishedAt;
  if (update && !differsFromPublished(a)) redirect(`/articles/${id}`);
  if (update && !note) fail('Say what changed: the note is shown with the article.');
  const corrections = update ? [{ at: new Date().toISOString(), note: `Updated: ${note}` }, ...((a.corrections as Correction[]) ?? [])] : (a.corrections as Correction[]);
  await prisma.article.update({
    where: { id },
    data: {
      published: snapshot, corrections, publishedById: user.id,
      ...(update ? { publishedUpdatedAt: new Date() } : { publishedAt: new Date(), retractedAt: null }),
    },
  });
  await audit(user.id, update ? 'article.publish_update' : 'article.publish', `article:${id}`, { slug: a.slug, ...(note ? { note } : {}) });
  await queuePublishedAudio(id);
  revalidatePath(publicArticlePath(a.slug));
  redirect(`/articles/${id}?published=1`);
}

/**
 * Queue the recording of an article's published version for the public site's Listen, unless that
 * version is already recorded or being recorded. English only: the voice reads English.
 */
async function queuePublishedAudio(id: string) {
  const a = await prisma.article.findUniqueOrThrow({ where: { id }, select: { published: true, publishedAudioHash: true, publishedAudioStatus: true } });
  const p = a.published as PublishedArticle | null;
  if (!p || !speaksDraft(p.lang)) return;
  const hash = speechHash(articleSpeech(p.title, byline(p.authors), p.markdown));
  if (a.publishedAudioHash === hash && (a.publishedAudioStatus === 'READY' || a.publishedAudioStatus === 'GENERATING')) return;
  await prisma.article.update({ where: { id }, data: { publishedAudioHash: hash, publishedAudioStatus: 'GENERATING', publishedAudioSeconds: null, publishedAudioError: null, publishedAudioAt: new Date() } });
  await enqueueSpeech({ kind: 'article-published', articleId: id }).catch(async (e) => {
    await prisma.article.updateMany({ where: { id, publishedAudioHash: hash }, data: { publishedAudioStatus: 'FAILED', publishedAudioError: 'Could not queue the recording' } });
    throw e;
  });
}

/** Record the published version again after a failure (editors). */
export async function retryPublishedAudio(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  await prisma.article.updateMany({ where: { id, publishedAudioStatus: 'FAILED' }, data: { publishedAudioStatus: null } });
  await queuePublishedAudio(id);
  await audit(user.id, 'article.audio_public', `article:${id}`);
  redirect(`/articles/${id}`);
}

/** Log a correction on a published article, or retract it with a reason (editors). Both are shown publicly. */
export async function correctArticle(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const note = String(formData.get('note') ?? '').trim().slice(0, 1000);
  const retract = formData.get('retract') === '1';
  if (!note) redirect(`/articles/${id}?error=${encodeURIComponent('Write the correction note.')}`);
  const a = await prisma.article.findUniqueOrThrow({ where: { id }, select: { slug: true, publishedAt: true, corrections: true } });
  if (!a.publishedAt) redirect(`/articles/${id}`);
  const corrections = [{ at: new Date().toISOString(), note: retract ? `Retracted: ${note}` : note }, ...((a.corrections as Correction[]) ?? [])];
  await prisma.article.update({ where: { id }, data: { corrections, ...(retract ? { retractedAt: new Date() } : {}) } });
  await audit(user.id, retract ? 'article.retract' : 'article.correct', `article:${id}`, { note });
  revalidatePath(publicArticlePath(a.slug));
  redirect(`/articles/${id}?saved=1`);
}

/** Approve the weekly rollup and send it to the community list (two-person rule: not whoever edited it last). */
export async function approveCommunityBrief(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const id = String(formData.get('id'));
  const b = await prisma.brief.findUniqueOrThrow({ where: { id }, select: { kind: true, archive: true, editedById: true, communitySentAt: true } });
  if (b.kind !== 'WEEKLY' || b.archive || b.communitySentAt) redirect(`/briefs/${id}`);
  if ((await getSetting<boolean>('publish.twoPersonRule')) && b.editedById === user.id) redirect(`/briefs/${id}?error=twoPerson`);
  const { count } = await prisma.brief.updateMany({ where: { id, approvedAt: null }, data: { approvedById: user.id, approvedAt: new Date() } });
  if (count) {
    await enqueueCommunity({ kind: 'brief', briefId: id });
    await audit(user.id, 'brief.approve_community', `brief:${id}`);
  }
  redirect(`/briefs/${id}?sending=1`);
}

/**
 * Send a brief to addresses a member types in: the same email subscribers get, with a footer
 * saying who sent it instead of an unsubscribe link (these people never subscribed).
 */
export async function emailBriefTo(_prev: { ok?: boolean; sent?: number; error?: string } | null, formData: FormData): Promise<{ ok?: boolean; sent?: number; error?: string }> {
  const user = await requireAuth('ANALYST');
  const id = String(formData.get('id') ?? '');
  const raw = String(formData.get('to') ?? '').split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const to = [...new Set(raw)];
  if (!to.length) return { error: 'Add at least one email address.' };
  if (to.length > 10) return { error: 'Up to 10 addresses at a time.' };
  const bad = to.filter((e) => !z.string().email().safeParse(e).success);
  if (bad.length) return { error: `Not an email address: ${bad.slice(0, 3).join(', ')}` };
  if (!(await hit(`brief-share:${user.id}`, { limit: 50, windowSec: 86_400 }))) return { error: 'You have sent 50 briefs today, the daily limit. Try again tomorrow.' };
  const b = await prisma.brief.findUnique({ where: { id }, select: { title: true, markdown: true } });
  if (!b) return { error: 'This brief no longer exists.' };
  const md = `${b.markdown}\n\n---\n${user.name || user.email} sent you this brief from erena.fyi.`;
  let sent = 0;
  for (const addr of to) if ((await sendEmail(addr, b.title, md)).sent) sent++; // one message each: addresses never disclosed to each other
  await audit(user.id, 'brief.share', `brief:${id}`, { recipients: to.length, sent });
  return sent ? { ok: true, sent } : { error: 'The email could not be sent. Try again in a moment.' };
}

// ------------------------------------------------------------------ narratives (E151)
const StoryKey = z.string().regex(/^[a-z0-9-]{1,80}$/);
const narrativeBack = (formData: FormData, key: string) => {
  const back = String(formData.get('back') ?? '');
  return back.startsWith('/narratives') ? back : `/narratives/${key}`;
};

/** An editor's title for a narrative (empty restores the title made from its key). */
export async function renameNarrative(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const key = StoryKey.parse(formData.get('key'));
  const title = String(formData.get('title') ?? '').trim().replace(/\s+/g, ' ').slice(0, 120) || null;
  await prisma.narrative.upsert({ where: { key }, create: { key, title, updatedById: user.id }, update: { title, updatedById: user.id } });
  await audit(user.id, 'narrative.rename', `narrative:${key}`, { title });
  revalidatePath('/narratives', 'layout');
  redirect(`/narratives/${key}?saved=1`);
}

/** "Not a narrative" (noise the model named a story) or back to a narrative. */
export async function setNarrativeStatus(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const key = StoryKey.parse(formData.get('key'));
  const status = z.enum(['ACTIVE', 'NOT_NARRATIVE']).parse(formData.get('status'));
  await prisma.narrative.upsert({ where: { key }, create: { key, status, updatedById: user.id }, update: { status, updatedById: user.id } });
  await audit(user.id, status === 'NOT_NARRATIVE' ? 'narrative.hide' : 'narrative.restore', `narrative:${key}`);
  revalidatePath('/narratives', 'layout');
  redirect(narrativeBack(formData, key));
}

/** Merge one narrative into another: its posts move, and later posts under its key go to the target. */
export async function mergeNarrative(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const source = StoryKey.parse(formData.get('source'));
  const target = StoryKey.parse(formData.get('target'));
  if (source === target) redirect(`/narratives/${target}`);
  const moved = await mergeNarratives(source, target, user.id);
  await audit(user.id, 'narrative.merge', `narrative:${target}`, { from: source, moved });
  revalidatePath('/narratives', 'layout');
  redirect(`/narratives/${target}?merged=${encodeURIComponent(source)}`);
}

// ------------------------------------------------------------------ scan for issues (E152)
const ScanScope = z.enum(['actors', 'narratives']);
const scanPage = (scope: Scope, extra = '') => `${scope === 'actors' ? '/entities' : '/narratives'}?view=scan${extra}`;

/** Ask the AI to check entries nobody has reviewed (one bounded model call, at most one per scope every 10 minutes). */
export async function startScan(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const scope = ScanScope.parse(formData.get('scope'));
  if (!(await getSetting<boolean>('llm.enabled'))) redirect(scanPage(scope, '&error=llm'));
  const last = await prisma.scanRun.findFirst({ where: { scope }, orderBy: { createdAt: 'desc' }, select: { status: true, createdAt: true } });
  if (last && (last.status === 'RUNNING' || Date.now() - last.createdAt.getTime() < AI_COOLDOWN_MS)) redirect(scanPage(scope, '&error=wait'));
  const run = await prisma.scanRun.create({ data: { scope, startedById: user.id } });
  await enqueueScan({ runId: run.id });
  await audit(user.id, 'scan.start', `scan:${run.id}`, { scope });
  redirect(scanPage(scope, '&started=1'));
}

/**
 * Act on one issue from a scan: remove, merge (into the first subject), change an actor's kind,
 * keep (not flagged again), or "not the same" for a duplicate.
 */
export async function resolveIssue(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const scope = ScanScope.parse(formData.get('scope'));
  const op = z.enum(['remove', 'merge', 'kind', 'keep', 'not_same']).parse(formData.get('op'));
  const subjects = [...new Set(formData.getAll('subject').map(String).filter(Boolean))].slice(0, 6);
  const findingId = String(formData.get('findingId') ?? '') || null;
  if (!subjects.length) redirect(scanPage(scope));
  const now = new Date();
  if (scope === 'actors') {
    const found = await prisma.entity.findMany({ where: { id: { in: subjects } }, select: { id: true } });
    if (found.length !== subjects.length) await closeFinding(findingId, 'APPLIED', user.id, () => redirect(scanPage(scope, '&error=gone')));
    if (op === 'remove') {
      await prisma.entity.updateMany({ where: { id: { in: subjects } }, data: { status: 'DISMISSED', confirmedById: null } });
      await prisma.item.updateMany({ where: { entityId: { in: subjects } }, data: { entityId: null } });
    } else if (op === 'merge') {
      for (const other of subjects.slice(1)) await mergeEntities(other, subjects[0], user.id);
    } else if (op === 'kind') {
      const kind = z.enum(['PERSON', 'ORGANIZATION', 'OUTLET', 'ACCOUNT']).parse(formData.get('kind')) as EntityKind;
      await prisma.entity.update({ where: { id: subjects[0] }, data: { kind, editedById: user.id, editedAt: now } });
    } else if (op === 'keep') {
      await prisma.entity.updateMany({ where: { id: { in: subjects } }, data: { scanKeptAt: now } });
    } else {
      for (const a of subjects) {
        const e = await prisma.entity.findUniqueOrThrow({ where: { id: a }, select: { notSameAs: true } });
        await prisma.entity.update({ where: { id: a }, data: { notSameAs: [...new Set([...e.notSameAs, ...subjects.filter((b) => b !== a)])] } });
      }
    }
  } else {
    const keys = subjects.map((k) => StoryKey.parse(k));
    if (op === 'remove') {
      for (const key of keys) await prisma.narrative.upsert({ where: { key }, create: { key, status: 'NOT_NARRATIVE', updatedById: user.id }, update: { status: 'NOT_NARRATIVE', updatedById: user.id } });
    } else if (op === 'merge') {
      for (const other of keys.slice(1)) await mergeNarratives(other, keys[0], user.id);
    } else if (op === 'keep') {
      for (const key of keys) await prisma.narrative.upsert({ where: { key }, create: { key, scanKeptAt: now, updatedById: user.id }, update: { scanKeptAt: now, updatedById: user.id } });
    } else if (op === 'not_same') {
      for (const key of keys) {
        const row = await prisma.narrative.findUnique({ where: { key }, select: { notSameAs: true } });
        const notSameAs = [...new Set([...(row?.notSameAs ?? []), ...keys.filter((k) => k !== key)])];
        await prisma.narrative.upsert({ where: { key }, create: { key, notSameAs, updatedById: user.id }, update: { notSameAs, updatedById: user.id } });
      }
    }
  }
  await closeFinding(findingId, op === 'keep' || op === 'not_same' ? 'KEPT' : 'APPLIED', user.id);
  await audit(user.id, `scan.${op}`, `scan:${scope}`, { subjects, findingId, kind: String(formData.get('kind') ?? '') || undefined });
  revalidatePath(scope === 'actors' ? '/entities' : '/narratives', 'layout');
  redirect(scanPage(scope, `&done=${op}`));
}

/** Remove every entry of one group at once (entries that are not actors, or not narratives). */
export async function removeAllIssues(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const scope = ScanScope.parse(formData.get('scope'));
  const subjects = formData.getAll('subject').map(String).filter(Boolean).slice(0, 500);
  const findingIds = formData.getAll('findingId').map(String).filter(Boolean);
  if (scope === 'actors') {
    await prisma.entity.updateMany({ where: { id: { in: subjects } }, data: { status: 'DISMISSED', confirmedById: null } });
    await prisma.item.updateMany({ where: { entityId: { in: subjects } }, data: { entityId: null } });
  } else {
    for (const key of subjects.map((k) => StoryKey.parse(k))) await prisma.narrative.upsert({ where: { key }, create: { key, status: 'NOT_NARRATIVE', updatedById: user.id }, update: { status: 'NOT_NARRATIVE', updatedById: user.id } });
  }
  if (findingIds.length) await prisma.scanFinding.updateMany({ where: { id: { in: findingIds } }, data: { status: 'APPLIED', resolvedById: user.id, resolvedAt: new Date() } });
  await audit(user.id, 'scan.remove_all', `scan:${scope}`, { n: subjects.length });
  revalidatePath(scope === 'actors' ? '/entities' : '/narratives', 'layout');
  redirect(scanPage(scope, `&removed=${subjects.length}`));
}

async function closeFinding(id: string | null, status: 'APPLIED' | 'KEPT', userId: string, then?: () => never) {
  if (id) await prisma.scanFinding.updateMany({ where: { id, status: 'OPEN' }, data: { status, resolvedById: userId, resolvedAt: new Date() } });
  if (then) then();
}

// ------------------------------------------------------------------ batch actions on tables
/** The selected rows: the ticked ids, or with "all matching" the filters sent along (f_*). */
function bulkFilters(formData: FormData): Record<string, string> | null {
  if (formData.get('all') !== '1') return null;
  return Object.fromEntries([...formData.entries()].filter(([k]) => k.startsWith('f_')).map(([k, v]) => [k.slice(2), String(v)]));
}
const bulkIds = (formData: FormData) => formData.getAll('ids').map(String).filter(Boolean).slice(0, 1000);
/** Back to the list as it was (same filters and sort), with a note of what was done. */
function bulkBack(formData: FormData, base: string, op: string, n: number) {
  const back = String(formData.get('back') ?? '');
  const u = new URL(back.startsWith(base) ? back : base, 'http://x');
  u.searchParams.delete('page');
  u.searchParams.set('bulk', op);
  u.searchParams.set('n', String(n));
  return `${u.pathname}${u.search}`;
}

/** Confirm, remove or restore many actors at once. */
export async function bulkActors(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const op = z.enum(['confirm', 'remove', 'restore']).parse(formData.get('op'));
  const f = bulkFilters(formData);
  const ids = f ? (await prisma.entity.findMany({ where: actorWhere(f), select: { id: true }, take: 5000 })).map((e) => e.id) : bulkIds(formData);
  if (ids.length) {
    if (op === 'confirm') await prisma.entity.updateMany({ where: { id: { in: ids }, status: { not: 'CONFIRMED' } }, data: { status: 'CONFIRMED', confirmedById: user.id } });
    if (op === 'restore') await prisma.entity.updateMany({ where: { id: { in: ids }, status: 'DISMISSED' }, data: { status: 'PROPOSED', confirmedById: null } });
    if (op === 'remove') {
      await prisma.entity.updateMany({ where: { id: { in: ids } }, data: { status: 'DISMISSED', confirmedById: null } });
      await prisma.item.updateMany({ where: { entityId: { in: ids } }, data: { entityId: null } });
    }
    await audit(user.id, `entity.bulk_${op}`, undefined, { n: ids.length, ids: ids.slice(0, 200), all: !!f });
  }
  revalidatePath('/entities', 'layout');
  redirect(bulkBack(formData, '/entities', op, ids.length));
}

/** Remove, restore or merge many narratives at once (merge: into the one with the most posts). */
export async function bulkNarratives(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const op = z.enum(['remove', 'restore', 'merge']).parse(formData.get('op'));
  const f = bulkFilters(formData);
  const { computeRadar, filterRadar } = await import('@/lib/pipeline/radar');
  const keys = (f ? filterRadar(await computeRadar(8), f).map((r) => r.storyKey) : bulkIds(formData)).map((k) => StoryKey.parse(k));
  if (op === 'merge') {
    if (keys.length < 2) redirect(bulkBack(formData, '/narratives', 'merge', 0));
    const counts = await prisma.item.groupBy({ by: ['storyKey'], where: { storyKey: { in: keys } }, _count: true });
    const n = new Map(counts.map((c) => [c.storyKey!, c._count]));
    const [target, ...rest] = [...keys].sort((a, b) => (n.get(b) ?? 0) - (n.get(a) ?? 0));
    for (const k of rest) await mergeNarratives(k, target, user.id);
    await audit(user.id, 'narrative.bulk_merge', `narrative:${target}`, { from: rest });
    revalidatePath('/narratives', 'layout');
    redirect(`/narratives/${target}?merged=${encodeURIComponent(rest[0])}`);
  }
  const status = op === 'remove' ? 'NOT_NARRATIVE' : 'ACTIVE';
  for (const key of keys) await prisma.narrative.upsert({ where: { key }, create: { key, status, updatedById: user.id }, update: { status, updatedById: user.id } });
  if (keys.length) await audit(user.id, `narrative.bulk_${op}`, undefined, { n: keys.length, keys: keys.slice(0, 200), all: !!f });
  revalidatePath('/narratives', 'layout');
  redirect(bulkBack(formData, '/narratives', op, keys.length));
}

/** Resend invitations, disable, enable (editors) or delete (admins) many subscribers at once. */
export async function bulkSubscribers(formData: FormData) {
  const user = await requireAuth('EDITOR');
  const op = z.enum(['resend', 'disable', 'enable', 'delete']).parse(formData.get('op'));
  if (op === 'delete') await requireAuth('ADMIN');
  const f = bulkFilters(formData);
  const where = f ? subscriberWhere(f) : { id: { in: bulkIds(formData) } };
  const subs = await prisma.subscriber.findMany({ where, select: { id: true, status: true, confirmedAt: true, unsubscribedAt: true }, take: 5000 });
  const inviter = user.name || user.email;
  let n = 0;
  if (op === 'delete') {
    const ids = subs.filter((s) => s.status === 'DISABLED' || s.status === 'UNSUBSCRIBED').map((s) => s.id); // only reviewed entries
    n = (await prisma.subscriber.deleteMany({ where: { id: { in: ids } } })).count;
  } else if (op === 'disable') {
    n = (await prisma.subscriber.updateMany({ where: { id: { in: subs.map((s) => s.id) }, status: { in: ['INVITED', 'ACTIVE'] } }, data: { status: 'DISABLED', disabledById: user.id, disabledAt: new Date() } })).count;
  } else if (op === 'enable') {
    for (const s of subs.filter((s) => s.status === 'DISABLED')) {
      const status = s.confirmedAt && !s.unsubscribedAt ? 'ACTIVE' : 'INVITED';
      await prisma.subscriber.update({ where: { id: s.id }, data: { status, disabledById: null, disabledAt: null } });
      if (status === 'INVITED') await enqueueCommunity({ kind: 'invite', subscriberId: s.id, inviter });
      n++;
    }
  } else {
    for (const s of subs.filter((s) => s.status === 'INVITED')) { await enqueueCommunity({ kind: 'invite', subscriberId: s.id, inviter }); n++; }
  }
  if (n) await audit(user.id, `subscriber.bulk_${op}`, undefined, { n, all: !!f });
  revalidatePath('/subscribers');
  const back = String(formData.get('back') ?? '');
  redirect(bulkBack(formData, back.startsWith('/admin/subscribers') ? '/admin/subscribers' : '/subscribers', op, n));
}

/** Run, enable or disable many sources at once (admins). Runs to the same host are spaced as in "Run all". */
export async function bulkSources(formData: FormData) {
  const user = await requireAuth('ADMIN');
  const op = z.enum(['run', 'enable', 'disable']).parse(formData.get('op'));
  const { sourceWhere } = await import('@/lib/sources');
  const f = bulkFilters(formData);
  const sources = await prisma.source.findMany({ where: f ? sourceWhere(f) : { id: { in: bulkIds(formData) } }, select: { id: true, kind: true, enabled: true } });
  let n = 0;
  if (op === 'run') {
    const seen: Record<string, number> = {};
    for (const s of sources.filter((s) => s.enabled)) {
      const k = (seen[s.kind] = (seen[s.kind] ?? -1) + 1);
      await enqueueCollect({ sourceId: s.id, manual: true }, k * (s.kind === 'reddit' ? 20_000 : s.kind === 'youtube' ? 30_000 : 5_000));
      n++;
    }
  } else {
    n = (await prisma.source.updateMany({ where: { id: { in: sources.map((s) => s.id) } }, data: { enabled: op === 'enable' } })).count;
  }
  if (n) await audit(user.id, `source.bulk_${op}`, undefined, { n, ids: sources.map((s) => s.id).slice(0, 200) });
  revalidatePath('/admin/sources');
  redirect(bulkBack(formData, '/admin/sources', op, n));
}
