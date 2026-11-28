/**
 * Full text of a post (E208). Search collection keeps only the engine's snippet (a web post's
 * median is ~100 characters), so readers saw our verdict before what the post says, and triage
 * judged from the snippet. A post triage finds relevant is read once from its page (or, when the
 * page is gone or blocks us, its evidence snapshot) as Markdown, shown on the item page, and,
 * while no editor has decided it, triaged again on the full text.
 */
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { createLogger } from '@/lib/logger';
import { enqueueFullText, enqueueTriage } from '@/lib/queue';
import { RESPONSE_WINDOW_DAYS } from '@/lib/queues';
import { writeSynopses } from '@/lib/pipeline/synopsis';

const log = createLogger('fulltext');

/** Platforms whose pages carry the post as an article. Social posts are whole already, or need a login. */
export const FULLTEXT_PLATFORMS = ['web', 'substack', 'medium', 'wikipedia', 'document'];
/** Text this long is the post itself (a capture, an RSS item with its body), not a snippet. */
export const SNIPPET_CHARS = 1500;
/** Under this, what the page gave is no more than a snippet or a consent wall. */
const MIN_BODY_CHARS = 400;
const MAX_BODY_CHARS = 60_000;
const SWEEP_LIMIT = 150;

/** A search hit on a site's front page, not on an article. */
export function isRootUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.pathname === '/' || u.pathname === '') && !u.search;
  } catch {
    return false;
  }
}

export function wantsFullText(it: { platform: string; url: string; text: string; bodyFetchedAt: Date | null }): boolean {
  return !it.bodyFetchedAt && FULLTEXT_PLATFORMS.includes(it.platform) && it.text.length < SNIPPET_CHARS && !isRootUrl(it.url);
}

/** Why a page could not be read, in words for the item page (the stored reason is the collector's own). */
export function unreadableReason(error: string): string {
  if (/google news/i.test(error)) return 'publisher page not found (Google News link)';
  if (/no more than the search snippet/i.test(error)) return 'page contains no more than the snippet';
  if (/no readable text/i.test(error)) return 'no readable article text';
  if (/page reader/i.test(error)) return 'page reader unavailable';
  if (/could not fetch|login|block|forbidden|40[13]/i.test(error)) return 'access refused or login required';
  return 'page could not be read';
}

/** Plain text of the Markdown body for a prompt: link targets dropped, so tokens go to what is said. */
export function bodyForPrompt(md: string): string {
  return md.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\n{3,}/g, '\n\n').trim();
}

/** Read one post's page. Every attempt is recorded, so a post is fetched once. */
export async function fetchFullText(itemId: string): Promise<{ ok: boolean; retriage: boolean }> {
  const it = await prisma.item.findUnique({ where: { id: itemId }, select: { id: true, url: true, title: true, authorName: true, text: true, platform: true, bodyFetchedAt: true, status: true, closedAt: true, reviewedById: true, _count: { select: { responses: true } } } });
  if (!it || !wantsFullText(it)) return { ok: false, retriage: false };
  let body: string | null = null;
  let error: string | null = null;
  let bodyUrl: string | null = null;
  try {
    const res = await fetch(`${config.collectorUrl()}/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: it.url, markdown: true, max_chars: MAX_BODY_CHARS, snapshot_key: it.id, title: it.title, publisher: it.authorName }),
      signal: AbortSignal.timeout(3 * 60_000),
    });
    const out = (await res.json()) as { markdown?: string | null; via?: string; resolved_url?: string | null; error?: string };
    const md = out.markdown?.trim() ?? '';
    if (out.error) error = out.error;
    else if (md.length < Math.max(MIN_BODY_CHARS, it.text.length + 100)) error = 'The page gave no more than the search snippet.';
    else {
      body = md;
      bodyUrl = out.resolved_url ?? null;
    }
  } catch (e) {
    error = `Could not reach the page reader (${(e as Error).name}).`;
  }
  await prisma.item.update({ where: { id: it.id }, data: { body, bodyUrl, bodyError: error?.slice(0, 500) ?? null, bodyFetchedAt: new Date() } });
  // Read it again on the full text while nobody has decided it; an editor's decision stands.
  const retriage = !!body && it.status === 'TRIAGED' && !it.closedAt && !it.reviewedById && it._count.responses === 0;
  if (retriage) {
    await prisma.item.update({ where: { id: it.id }, data: { status: 'NEW', triageAttempts: 0 } });
    await enqueueTriage({});
  } else if (body) {
    // Decided already, so triage will not read it again: its synopsis is written on its own.
    await writeSynopses([it.id]).catch((e) => log.warn({ err: (e as Error).message, id: it.id }, 'synopsis not written'));
  }
  log.info({ id: it.id, ok: !!body, chars: body?.length ?? 0, retriage, error }, 'full text');
  return { ok: !!body, retriage };
}

/**
 * Hourly: posts that should have their full text and do not (triaged before E208, or a fetch job
 * lost), highest score first. Open posts in the response window, or any post in an action queue.
 */
export async function sweepFullText(): Promise<number> {
  const since = new Date(Date.now() - RESPONSE_WINDOW_DAYS * 86_400_000);
  // Raw for the length test, so posts already whole never crowd out the ones that are not.
  const rows = await prisma.$queryRaw<{ id: string; url: string }[]>`
    SELECT id, url FROM "Item"
    WHERE status = 'TRIAGED' AND "bodyFetchedAt" IS NULL AND relevance >= 4
      AND platform = ANY(${FULLTEXT_PLATFORMS}) AND length(text) < ${SNIPPET_CHARS}
      AND ("occurredAt" >= ${since} OR (action IN ('REBUT', 'FLAG', 'AMPLIFY') AND "closedAt" IS NULL))
    ORDER BY score DESC
    LIMIT ${SWEEP_LIMIT * 2}`;
  const due = rows.filter((r) => !isRootUrl(r.url)).slice(0, SWEEP_LIMIT);
  for (const r of due) await enqueueFullText({ itemId: r.id });
  return due.length;
}
