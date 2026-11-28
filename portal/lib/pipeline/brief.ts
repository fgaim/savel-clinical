/**
 * Daily situation brief and weekly digest: an LLM-written editor's brief over the
 * ranked items, followed by deterministic sections. Citations by reference throughout.
 */
import { prisma } from '@/lib/prisma';
import { writeText } from '@/lib/llm';
import { prompt } from '@/lib/prompts';
import { narrativeCuration, titleOf } from '@/lib/narratives';
import { Citations } from '@/lib/citations';
import { createLogger } from '@/lib/logger';
import { computeRadar } from '@/lib/pipeline/radar';
import type { Action, Item, Prisma, Source } from '@/generated/prisma/client';

const log = createLogger('brief');

type Row = Item & { source: Pick<Source, 'name'> | null; entity?: { displayName: string } | null; factChecks?: { status: string }[] };

/** Only an unverified claim waits for a check; rhetoric and statements on record are answered (E201). */
const NEEDS_CHECK = (i: Item) => i.veracity === 'UNVERIFIED';
const effectiveAction = (i: Pick<Item, 'action' | 'finalAction'>) => i.finalAction ?? i.action;
/** The brief's lists, headed by plain statements a reader outside the team understands. `key` is the tile that counts it (lib/report.ts). */
/**
 * `fold`: one line per story (foldStories). For reports of an event (worth sharing, or waiting on
 * a check), where thirty outlets carry the same news. Not for claims to answer or abuse to report:
 * there each post is its own target, even on one narrative.
 */
export const SECTION: { key: 'rebut' | 'flag' | 'amplify' | 'check'; action: Action; title: string; limit: number; when?: (i: Item) => boolean; fold?: boolean }[] = [
  { key: 'rebut', action: 'REBUT', title: 'Rebut: False or misleading claims to push back', limit: 12, when: (i) => !NEEDS_CHECK(i) },
  { key: 'flag', action: 'FLAG', title: 'Flag: Abusive posts that should be reported', limit: 10 },
  { key: 'amplify', action: 'AMPLIFY', title: 'Amplify: Accurate reports worth spreading', limit: 10, fold: true },
  // Last: not yet a call to act, only to check.
  { key: 'check', action: 'REBUT', title: 'Check: Claims that need fact checking', limit: 8, when: NEEDS_CHECK, fold: true },
];

/** What kind of post it is, for link text when there is no author name: "a YouTube comment", "a post on X". */
const POST_KIND: Record<string, string> = { x: 'a post on X', youtube: 'a YouTube video', facebook: 'a Facebook post', instagram: 'an Instagram post', tiktok: 'a TikTok video', reddit: 'a Reddit post', telegram: 'a Telegram post', substack: 'a Substack post', medium: 'a Medium post', wikipedia: 'a Wikipedia edit' };

/** Link text for a cited item: the publication or author, else the kind of post; never our internal source name or a bare domain. */
function citeLabel(it: Row): string {
  if (it.authorName && it.authorName.length <= 60) return it.authorName;
  if (it.parentUrl) return it.platform === 'youtube' ? 'a YouTube comment' : 'a comment';
  if (POST_KIND[it.platform]) return POST_KIND[it.platform];
  try {
    return new URL(it.url).hostname.replace(/^www\./, '');
  } catch {
    return 'a source';
  }
}

const PLATFORM_NAME: Record<string, string> = { x: 'X', youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', reddit: 'Reddit', telegram: 'Telegram', wikipedia: 'Wikipedia', substack: 'Substack', medium: 'Medium' };
const HARM_WORD: Record<string, string> = { ABUSE: 'abuse', DEHUMANIZATION: 'dehumanising', INCITEMENT: 'incitement' };

/** Who said it and where, in words: "@user on YouTube", "Amhara Media Corporation on Facebook", "The Eastleigh Voice". */
/** X titles read 'Name on X: "post text"': the name X shows, and the text. */
function xTitle(it: Row): { name: string; text: string } | null {
  const m = it.platform === 'x' ? it.title.match(/^(.+?) on X:\s*"?\s*(.*?)"?\s*$/s) : null;
  return m ? { name: m[1].trim(), text: m[2].trim() } : null;
}

/**
 * Who said it, where: the actor erena linked it to, else the author or name the platform shows,
 * with the handle when it adds something ("The Asrat Blog (@renaissancedam) on X"). Generic
 * ("A post on X") only when nothing names the speaker.
 */
function byline(it: Row): string {
  const handle = it.authorHandle;
  // A name, not a handle: an actor registered under its handle ("@renaissancedam") gives way to the name the platform shows.
  const names = [it.entity?.displayName, it.authorName, xTitle(it)?.name].filter((n): n is string => !!n?.trim());
  const name = names.find((n) => !n.startsWith('@')) ?? names[0] ?? null;
  const who = name && handle && !name.toLowerCase().includes(handle.replace(/^@/, '').toLowerCase()) ? `${name} (${handle})` : name || handle;
  const where = PLATFORM_NAME[it.platform];
  if (who && where) return `${who} on ${where}`;
  if (who) return who;
  if (POST_KIND[it.platform]) return POST_KIND[it.platform].replace(/^a/, 'A');
  try {
    return new URL(it.url).hostname.replace(/^www\./, '');
  } catch {
    return 'A source';
  }
}

const TITLE_MAX = 110;
const PLATFORM_SUFFIXES = ['Facebook', 'YouTube', 'X', 'Instagram', 'TikTok', 'Substack', 'Medium', 'Reddit', 'Telegram'];

/** The post's own title, as a reader recognises it: without the X wrapper or a trailing " - Publisher", shortened only when very long. */
function postTitle(it: Row): string | null {
  let t = (xTitle(it)?.text ?? it.title).replace(/\s+/g, ' ').trim();
  // Not the publisher or platform tacked onto the end (" - The Eastleigh Voice", " | Facebook").
  for (const n of [it.authorName, it.entity?.displayName, ...PLATFORM_SUFFIXES]) {
    if (n) t = t.replace(new RegExp(`\\s+[-|–]\\s+${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '');
  }
  t = t.replace(/\s*(\.\.\.|…)$/, '…').trim();
  if (!t || /^comment on:/i.test(t)) return null;
  if (t.length <= TITLE_MAX) return t;
  const cut = t.slice(0, TITLE_MAX);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 60 ? cut.lastIndexOf(' ') : TITLE_MAX).replace(/[\s,;:–-]+$/, '')}…`;
}

/** A note only where the heading does not already say it: the kind of abuse, or "misleading" among false claims. */
/** The post's label, and "AI-checked" when its verdict is the agent's, not yet confirmed by an editor (E196). */
function note(it: Row): string {
  const n = it.harm && it.harm !== 'NONE' ? HARM_WORD[it.harm] : it.veracity === 'MISLEADING' ? 'misleading' : null;
  const ai = it.factChecks?.[0]?.status === 'APPLIED' ? 'AI-checked' : null;
  const parts = [n, ai].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

const sentence = (s: string) => { const t = s.trim(); return t && !/[.!?…]$/.test(t) ? `${t}.` : t; };
/** The first sentence of triage's "why it matters": the analysis a reader needs, kept short. */
const firstSentence = (s: string | null) => (s ? (s.trim().match(/^.+?[.!?](?=\s|$)/)?.[0] ?? s.trim()) : '');

/**
 * One post as a reader needs it: who said it where, what it says and why it matters, then the post
 * itself by its title ("Post: <title>"). In a comment thread, only who (the thread names the post).
 */
function line(it: Row, cites: Citations, inThread = false): string {
  const r = cites.ref(it.url, citeLabel(it));
  const who = inThread ? it.authorHandle || it.authorName || 'A commenter' : byline(it);
  const what = sentence(it.oneLiner || postTitle(it) || '');
  const why = inThread ? '' : sentence(firstSentence(it.whyItMatters));
  const article = it.platform === 'web' || it.platform === 'substack' || it.platform === 'medium';
  const kind = inThread ? 'Comment' : article ? 'Article' : 'Post';
  const title = inThread ? null : postTitle(it);
  // Characters that change Markdown's meaning inside link text (a stray ` starts inline code) are dropped.
  const link = title ? `${kind}: [${title.replace(/[[\]`*]/g, '')}](${r})` : `[Original ${kind.toLowerCase()}](${r})`;
  return `${inThread ? '  ' : ''}- **${who}**${note(it)}: ${[what, why].filter(Boolean).join(' ')} ${link}`;
}

/** The video or post a comment was left under, from the comment's title ("Comment on: <title>"). */
function parentTitle(it: Row): string {
  const t = it.title.replace(/^Comment on:\s*/i, '').trim();
  return t && t !== it.title.trim() ? t : 'the same post';
}

export const COMMENTS_TITLE = 'Comments: Posts whose comment threads need attention';

type CommentRow = { parentUrl: string | null; title: string; platform: string; action: Action | null; finalAction: Action | null; harm: Item['harm']; veracity: Item['veracity']; stance: Item['stance'] };
export type Thread = { url: string; title: string; label: string; where: string | null; sentence: string; attention: number };

/**
 * Comment threads worth a reader's attention, as facts about the post they are under: "23 comments
 * that need attention: 15 with false claims, 6 inciting violence". At least three such comments,
 * busiest first. The post's own title when erena has it, else the one in the comments' titles.
 */
export function commentActivity(comments: CommentRow[], posts: Pick<Row, 'url' | 'canonicalUrl' | 'title' | 'oneLiner' | 'authorName'>[], max = 6): Thread[] {
  const byParent = new Map<string, CommentRow[]>();
  for (const c of comments) if (c.parentUrl) byParent.set(c.parentUrl, [...(byParent.get(c.parentUrl) ?? []), c]);
  const out: Thread[] = [];
  for (const [url, cs] of byParent) {
    const act = (c: CommentRow) => c.finalAction ?? c.action;
    const incite = cs.filter((c) => c.harm === 'INCITEMENT' || c.harm === 'DEHUMANIZATION').length;
    const abuse = cs.filter((c) => c.harm === 'ABUSE').length;
    const falseClaims = cs.filter((c) => act(c) === 'REBUT' && (c.veracity === 'REFUTED' || c.veracity === 'MISLEADING')).length;
    const attention = cs.filter((c) => { const a = act(c); return a === 'REBUT' || a === 'FLAG'; }).length;
    if (attention < 3) continue;
    const supportive = cs.filter((c) => c.stance === 'SUPPORTIVE').length;
    const parts = [falseClaims && `${falseClaims} with false or misleading claims`, incite && `${incite} inciting violence or dehumanising`, abuse && `${abuse} abusive`].filter(Boolean);
    const post = posts.find((p) => p.url === url || p.canonicalUrl === url);
    const title = post?.title || parentTitle(cs[0] as Row);
    out.push({
      url, title: title === 'the same post' ? url : title, label: post?.authorName ?? title,
      where: PLATFORM_NAME[cs[0].platform] ?? null, attention,
      sentence: `${attention} comment${attention === 1 ? '' : 's'} that need attention${parts.length ? `: ${parts.join(', ')}` : ''}${supportive ? `; ${supportive} defended Eritrea` : ''}.`,
    });
  }
  return out.sort((a, b) => b.attention - a.attention).slice(0, max);
}

/** Same post twice (two links to one X post): the same headline from the same place. */
function dupKey(it: Row): string | null {
  if (it.parentUrl || it.title.length < 16) return null;
  return `${it.platform}:${it.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')}`;
}

/** A story key's words, without years: "egypt-sudan-eritrea-trilateral-aswan" → egypt, sudan, eritrea, trilateral, aswan. */
const storyWords = (key: string) => new Set(key.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !/^\d+$/.test(w)));

/**
 * Whether two story keys name the same story. Triage names each post's story on its own, so one
 * event reported by thirty outlets arrives under several keys ("egypt-sudan-eritrea-trilateral",
 * "…-trilateral-aswan", "aswan-trilateral-eritrea-sovereignty"): at least two words in common and
 * at least half of all their words.
 */
export function sameStory(a: string, b: string): boolean {
  if (a === b) return true;
  const wa = storyWords(a), wb = storyWords(b);
  const common = [...wa].filter((w) => wb.has(w)).length;
  return common >= 2 && common / new Set([...wa, ...wb]).size >= 0.5;
}

/** Story keys grouped by sameStory (transitively), each group as its keys. */
export function storyGroups(keys: string[]): string[][] {
  const uniq = [...new Set(keys)];
  const parent = uniq.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < uniq.length; i++) for (let j = i + 1; j < uniq.length; j++) if (sameStory(uniq[i], uniq[j])) parent[find(j)] = find(i);
  const groups = new Map<number, string[]>();
  uniq.forEach((k, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), k]));
  return [...groups.values()];
}

/**
 * One line per story: posts on the same story after the first (highest scored) become "Also
 * reported by" links on its line, so thirty outlets carrying one ministerial statement are one
 * entry, not a list of it. `rows` are in score order. Returns the leading posts and, by id, the
 * posts folded into each.
 */
export function foldStories(rows: Row[]): { rows: Row[]; also: Map<string, Row[]> } {
  const groups = storyGroups(rows.flatMap((r) => (r.storyKey ? [r.storyKey] : [])));
  const groupOf = new Map(groups.flatMap((g, i) => g.map((k) => [k, i] as const)));
  const lead = new Map<number, Row>();
  const also = new Map<string, Row[]>();
  const out: Row[] = [];
  for (const r of rows) {
    const g = r.storyKey ? groupOf.get(r.storyKey) : undefined;
    const first = g === undefined ? undefined : lead.get(g);
    if (first) { also.set(first.id, [...(also.get(first.id) ?? []), r]); continue; }
    if (g !== undefined) lead.set(g, r);
    out.push(r);
  }
  return { rows: out, also };
}

/** At most this many outlets are named on a folded line; the rest are counted. */
const ALSO_NAMED = 4;

/** " Also reported by [A](…), [B](…) and 3 more." */
function alsoReported(more: Row[], cites: Citations): string {
  if (!more.length) return '';
  const named = more.slice(0, ALSO_NAMED).map((m) => { const l = citeLabel(m).replace(/[[\]`*]/g, ''); return `[${l}](${cites.ref(m.url, l)})`; });
  const rest = more.length - named.length;
  const list = rest ? `${named.join(', ')} and ${rest} more` : named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0];
  return ` Also reported by ${list}.`;
}

/**
 * A section's posts as Markdown: comments left under the same video or post are grouped under it,
 * so a reader sees one thread, not its headline over and over. Every post is a list line starting
 * "- [" (top level or indented): lib/report.ts counts them.
 */
export function sectionLines(rows: Row[], cites: Citations, also?: Map<string, Row[]>): string {
  const byParent = new Map<string, Row[]>();
  for (const r of rows) if (r.parentUrl) byParent.set(r.parentUrl, [...(byParent.get(r.parentUrl) ?? []), r]);
  const out: string[] = [];
  const done = new Set<string>();
  for (const r of rows) {
    const group = r.parentUrl ? byParent.get(r.parentUrl)! : [];
    if (group.length < 2) { out.push(cites.resolve(line(r, cites) + alsoReported(also?.get(r.id) ?? [], cites)).markdown); continue; }
    if (done.has(r.parentUrl!)) continue;
    done.add(r.parentUrl!);
    const where = PLATFORM_NAME[r.platform] ? ` on ${PLATFORM_NAME[r.platform]}` : '';
    const head = `- ${group.length} comments under [${parentTitle(r)}](${cites.ref(r.parentUrl!, parentTitle(r))})${where}:`;
    out.push(cites.resolve(head).markdown, ...group.map((g) => cites.resolve(line(g, cites, true)).markdown));
  }
  return out.join('\n');
}

/**
 * What the brief is, in one sentence under its title: readers outside the team (subscribers, a
 * forwarded email, the PDF) meet it cold. Fixed text, so older briefs show it too (lib/report.ts).
 */
export function briefIntro(kind: 'DAILY' | 'WEEKLY'): string {
  return kind === 'DAILY'
    ? 'This is the daily brief from erena.fyi. It covers what was said about Eritrea and Eritreans online over the past day, and where the community\'s intervention may be needed: answering false claims, reporting abuse, sharing accurate reporting and checking what is not yet confirmed.'
    : 'This is the weekly digest from erena.fyi. It covers what was said about Eritrea and Eritreans online over the past week, the narratives gaining ground, and where the community\'s intervention may be needed: answering false claims, reporting abuse, sharing accurate reporting and checking what is not yet confirmed.';
}

/** Intros earlier briefs carry in their Markdown, so the page and PDF can replace them with today's. */
export const PAST_INTROS = [
  'This is the daily brief from erena.fyi. It covers what was said about Eritrea and Eritreans online over the past day, and where your help is needed: answering false claims, reporting abuse, sharing accurate reporting and checking what is not yet confirmed.',
  'This is the weekly digest from erena.fyi. It covers what was said about Eritrea and Eritreans online over the past week, the narratives gaining ground, and where your help is needed: answering false claims, reporting abuse, sharing accurate reporting and checking what is not yet confirmed.',
  'This is the daily brief from erena.fyi. It covers what was said about Eritrea and Eritreans online over the past day, and where your help is needed.',
  'This is the weekly digest from erena.fyi. It covers what was said about Eritrea and Eritreans online over the past week, the narratives gaining ground, and where your help is needed.',
  'The erena.fyi daily brief: what was said about Eritrea and Eritreans online in the past day, which claims are false or misleading, what is abusive enough to report, and what is accurate and worth sharing. A short summary comes first; the lists below link to every original post.',
  'The erena.fyi weekly digest: the week in what was said about Eritrea and Eritreans online, the claims to answer, the abuse to report, the content worth sharing and the narratives gaining ground. A short summary comes first; the lists below link to every original post.',
];

/** A post said more than this many days before the period is old news, however late we found it. */
export const FRESH_DAYS = 3;

/**
 * Which posts a brief covers. A live brief: posts new to erena in the period (`by`: triaged,
 * or collected for the PDF's counts) that were also said recently, so a post from weeks ago
 * found today (e.g. by a bootstrap run) never reaches today's brief. An archive digest, built
 * after the fact: posts said in the period, whenever they were found.
 */
export function briefScope(start: Date, end: Date, archive: boolean, by: 'triagedAt' | 'collectedAt' = 'triagedAt'): Prisma.ItemWhereInput {
  if (archive) return { status: 'TRIAGED', reviewStatus: { not: 'REJECTED' }, occurredAt: { gte: start, lte: end } };
  return { status: 'TRIAGED', reviewStatus: { not: 'REJECTED' }, [by]: { gte: start, lte: end }, occurredAt: { gte: new Date(start.getTime() - FRESH_DAYS * 86_400_000) } };
}

/** The end of an archive digest's period: the last millisecond of its (UTC) date. */
export function archiveEnd(day: Date): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1) - 1);
}

/** Fewer words than this is not a summary: the model answered with next to nothing. */
export const SUMMARY_MIN_WORDS = 60;
export const wordCount = (s: string) => s.replace(/\]\([^)]*\)/g, ']').split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;

/** The editor's summary could not be written; the job retries before publishing without it. */
export class BriefSummaryUnavailable extends Error {}

/**
 * Build (or rebuild) the brief for the period ending at `date`. If the model cannot write the
 * editor's summary, this throws BriefSummaryUnavailable so the job retries, unless `final`:
 * then the brief is published without that section (never with an apology in it).
 */
export async function buildBrief(kind: 'DAILY' | 'WEEKLY', date = new Date(), opts: { final?: boolean; archive?: boolean } = {}): Promise<string> {
  const days = kind === 'DAILY' ? 1 : 7;
  const end = new Date(date);
  const archive = opts.archive ?? false;
  // An archive period is whole days: it ends at the last millisecond of its date (archiveEnd).
  const start = new Date(end.getTime() - days * 86_400_000 + (archive ? 1 : 0));
  // Posts with reach of their own. Comments under someone else's post are not brief material on
  // their own (E174): they are counted onto the post they were left on (commentActivity).
  const items: Row[] = await prisma.item.findMany({
    where: { ...briefScope(start, end, archive), relevance: { gte: 4 }, parentUrl: null },
    include: { source: { select: { name: true } }, entity: { select: { displayName: true } }, factChecks: { where: { status: { in: ['APPLIED', 'ACCEPTED'] } }, orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } } },
    orderBy: { score: 'desc' },
    take: 300,
  });
  const comments = await prisma.item.findMany({
    where: { ...briefScope(start, end, archive), relevance: { gte: 4 }, parentUrl: { not: null } },
    select: { parentUrl: true, title: true, platform: true, action: true, finalAction: true, harm: true, veracity: true, stance: true },
    take: 5000,
  });
  // Team picks: analyst MUST flags and MUST watch topics are always covered, whatever their score.
  const picks: Row[] = await prisma.item.findMany({
    where: archive
      ? { ...briefScope(start, end, true), OR: [{ pick: 'MUST' }, { watchTopic: { tag: 'MUST' } }] }
      : { status: 'TRIAGED', AND: [{ OR: [briefScope(start, end, false), { pickedAt: { gte: start, lte: end } }] }, { OR: [{ pick: 'MUST' }, { watchTopic: { tag: 'MUST' } }] }] },
    include: { source: { select: { name: true } }, entity: { select: { displayName: true } }, factChecks: { where: { status: { in: ['APPLIED', 'ACCEPTED'] } }, orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } } },
    orderBy: { score: 'desc' },
    take: 20,
  });
  const pickIds = new Set(picks.map((p) => p.id));

  const cites = new Citations();
  const pool = [...picks, ...items.filter((i) => !pickIds.has(i.id))].slice(0, kind === 'DAILY' ? 60 : 120);
  const input = pool
    .map((it) => {
      const r = cites.ref(it.url, citeLabel(it));
      return `[${r}] (${pickIds.has(it.id) ? 'TEAM PICK: must cover, ' : ''}${effectiveAction(it)}, score ${it.score}, story: ${it.storyKey ?? '-'}) ${it.platform}${it.source ? ` / ${it.source.name}` : ''}${it.authorName ? ` / ${it.authorName}` : ''}\n${it.title}\n${it.oneLiner ?? ''}${it.claims.length ? `\nclaims: ${it.claims.join(' | ')}` : ''}`;
    })
    .join('\n\n');
  const threads = commentActivity(comments, items);
  const threadInput = threads.length
    ? `\n\nCOMMENT ACTIVITY: comment threads under posts. Never cite or quote an individual comment; where a thread matters, say what it shows about the post, citing the post.\n${threads.map((t) => `[${cites.ref(t.url, t.label)}] ${t.title}: ${t.sentence}`).join('\n')}`
    : '';

  let editorBrief: string | null = '_No items in this period._';
  let model: string | null = null;
  if (pool.length) {
    try {
      const ask = async (fresh: boolean) => writeText(await prompt('brief.system'), `Brief: ${kind === 'DAILY' ? 'daily, at most 250 words' : 'weekly, at most 400 words'}\nPeriod: ${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}\n\n${input}${threadInput}`, `brief-${kind.toLowerCase()}`, 'brief', 16000, { fresh });
      // A near-empty answer is a failure, not a summary (the weekly digest of 13 Nov 2026 went out
      // without one): ask once more, past the cache, then let the job retry.
      let out = await ask(false);
      if (wordCount(out.text) < SUMMARY_MIN_WORDS) {
        log.warn({ kind, words: wordCount(out.text) }, 'editor brief nearly empty; asking again');
        out = await ask(true);
      }
      if (wordCount(out.text) < SUMMARY_MIN_WORDS) throw new Error(`editor brief nearly empty (${wordCount(out.text)} words)`);
      editorBrief = cites.resolve(out.text).markdown;
      model = out.model;
    } catch (e) {
      if (!opts.final) {
        log.warn({ err: (e as Error).message, kind }, 'editor brief failed; the job will retry');
        throw new BriefSummaryUnavailable((e as Error).message);
      }
      log.warn({ err: (e as Error).message, kind }, 'editor brief failed on the last attempt; publishing without it');
      editorBrief = null;
    }
  }

  // Rising stories: independent sources per story key (not keys an editor marked "not a narrative").
  const cur = await narrativeCuration();
  const stories = new Map<string, Set<string>>();
  for (const it of items) {
    if (!it.storyKey || cur.hidden.has(it.storyKey)) continue;
    const set = stories.get(it.storyKey) ?? new Set<string>();
    set.add(it.sourceId ?? `capture:${it.id}`);
    for (const s of it.alsoSeenIn) set.add(s);
    stories.set(it.storyKey, set);
  }
  // Keys that name one story (sameStory) count as one: its sources together, under its most carried key.
  const rising = storyGroups([...stories.keys()])
    .map((g) => {
      const top = g.reduce((a, b) => (stories.get(b)!.size > stories.get(a)!.size ? b : a));
      return [top, new Set(g.flatMap((k) => [...stories.get(k)!]))] as const;
    })
    .filter(([, s]) => s.size >= 2).sort((a, b) => b[1].size - a[1].size).slice(0, 10);

  // The brief's numbers are the posts it lists (lib/report.ts counts them from these sections).
  const sections = SECTION.map(({ action, title, limit, when, fold }) => {
    const seen = new Set<string>();
    const listed = items
      .filter((i) => effectiveAction(i) === action && (!when || when(i)))
      .filter((i) => { const k = dupKey(i); if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; });
    const { rows, also } = fold ? foldStories(listed) : { rows: listed, also: undefined };
    if (!rows.length) return '';
    return `## ${title}\n\n${sectionLines(rows.slice(0, limit), cites, also)}`;
  }).filter(Boolean);

  // Weekly digest: the narrative radar, so trends carry across weeks.
  let radar = '';
  if (kind === 'WEEKLY') {
    // The stories that carried the week: at least five posts, or rising. Trends are over eight weeks.
    const rows = (await computeRadar(8, end)).filter((r) => (r.weekly.at(-1) ?? 0) >= 5 || r.trend === 'rising').slice(0, 8);
    if (rows.length) {
      radar = `## Narratives: The stories that carried the week\n\n| Narrative | This week | Week before | Trend over 8 weeks |\n| --- | --- | --- | --- |\n${rows.map((r) => `| ${r.title} | ${r.weekly.at(-1) ?? 0} | ${r.weekly.at(-2) ?? 0} | ${r.trend} |`).join('\n')}`;
    }
  }

  const label = kind === 'DAILY' ? `Daily brief · ${end.toISOString().slice(0, 10)}` : `Weekly digest · week ending ${end.toISOString().slice(0, 10)}`;
  const md = [
    `# ${label}`,
    briefIntro(kind),
    `_Based on ${items.length} relevant posts${comments.length ? ` and ${comments.length} comments on them` : ''}._`,
    archive ? '_Archive digest: built later from the posts published that week, including those erena found afterwards._' : '',
    editorBrief ? '## Editor\'s brief' : '',
    editorBrief ?? '',
    picks.length ? `## Team picks: Posts the team marked for attention\n\n${sectionLines(picks, cites)}` : '',
    ...sections,
    threads.length ? `## ${COMMENTS_TITLE}\n\n${threads.map((t) => `- [${t.title}](${t.url})${t.where ? ` on ${t.where}` : ''} drew ${t.sentence}`).join('\n')}` : '',
    // The weekly digest's narratives table covers what Trending would say.
    rising.length && kind === 'DAILY' ? `## Trending: Stories reported by several sources\n\n${rising.map(([k, s]) => `- **${titleOf(k, cur)}**: reported by ${s.size} sources`).join('\n')}` : '',
    radar,
  ].filter(Boolean).join('\n\n');

  const day = new Date(end.toISOString().slice(0, 10));
  const existing = await prisma.brief.findUnique({ where: { kind_date: { kind, date: day } }, select: { id: true, communitySentAt: true } });
  if (existing?.communitySentAt) {
    log.info({ kind, id: existing.id }, 'brief already sent to community; skipping overwrite');
    return existing.id;
  }
  const brief = await prisma.brief.upsert({
    where: { kind_date: { kind, date: day } },
    create: { kind, date: day, title: label, markdown: md, model, itemCount: items.length, archive },
    update: { title: label, markdown: md, model, itemCount: items.length, archive, editedById: null, editedAt: null, approvedById: null, approvedAt: null },
  });
  log.info({ kind, items: items.length, id: brief.id }, 'brief built');
  return brief.id;
}
