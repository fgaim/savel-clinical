/**
 * The single seam for evidence retrieval (savel-core "Fabric" convention): every search
 * over the knowledge base goes through here. Postgres full-text search today (GIN index on
 * to_tsvector('english', text)); swapping in pgvector changes only this file. Web search for the
 * agents is here too: Tavily, falling back to the self-hosted SearXNG (E198).
 */
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';

export type Passage = {
  chunkId: string;
  documentId: string;
  title: string;
  citation: string | null;
  url: string | null;
  kind: string;
  tier: number;
  page: number | null;
  text: string;
  rank: number;
  /** Share of the query's word weight this passage contains (0-1): how fully it bears on the query. */
  match: number;
};

const RETRIEVE_TTL_MS = 30_000;
const retrieveCache = new Map<string, { at: number; passages: Passage[] }>();

export function clearRetrieveCache() {
  retrieveCache.clear();
}

/**
 * Passages relevant to `query`, best first: ranked by the rarity of the words they share with
 * it, then by proximity, weighted toward primary and curated sources (E143).
 */
export async function retrieve(query: string, limit = 8): Promise<Passage[]> {
  const q = query.slice(0, 2000);
  if (!q.trim()) return [];
  const cacheKey = `${limit}:${q}`;
  const cached = retrieveCache.get(cacheKey);
  if (cached && Date.now() - cached.at < RETRIEVE_TTL_MS) return cached.passages;

  // Each query word is weighted by its rarity across passages (inverse document frequency): a
  // passage that matches "PFDJ" and "sanctions" beats one that only repeats "Eritrea". Candidates
  // come from the distinctive words (in under a quarter of passages), common words still add a
  // little, and word proximity (cover density) breaks ties. Primary and curated passages rank up.
  // Uses `to_tsvector('english', c.text)` so Postgres uses the GIN index `KbChunk_fts_idx`
  // (which indexes both stemmed English tokens and exact Ge'ez/Arabic tokens).
  const rows = await prisma.$queryRaw<Passage[]>`
    WITH lx AS (SELECT unnest(tsvector_to_array(to_tsvector('english', ${q}))) AS w),
    n AS (SELECT greatest(count(*), 1)::float AS n FROM "KbChunk"),
    counts AS (
      SELECT w, quote_literal(w)::tsquery AS tq,
             (SELECT count(*) FROM "KbChunk" c WHERE to_tsvector('english', c.text) @@ quote_literal(w)::tsquery) AS cnt
      FROM lx
    ),
    -- Words no passage contains stay in the weights: they are part of the claim, so a passage
    -- missing them must score a lower match. Only the candidate query leaves them out.
    wt AS (
      SELECT tq, cnt, greatest(ln((SELECT n FROM n) / (1 + cnt)), 0) AS idf
      FROM counts
    ),
    q AS (
      SELECT coalesce(
        (SELECT string_agg(tq::text, ' | ') FROM wt WHERE cnt > 0 AND idf >= ln(4)),
        (SELECT string_agg(tq::text, ' | ') FROM wt WHERE cnt > 0 AND idf > 0),
        '''zzzznomatch''')::tsquery AS tsq
    )
    SELECT c.id AS "chunkId", c."documentId", d.title, d.citation, d.url, d.kind::text AS kind, d."reliabilityTier" AS tier,
           c.page, c.text,
           ((SELECT sum(wt.idf) FROM wt WHERE to_tsvector('english', c.text) @@ wt.tq) / nullif((SELECT sum(idf) FROM wt), 0))::float AS match,
           ((SELECT sum(wt.idf) FROM wt WHERE to_tsvector('english', c.text) @@ wt.tq) * (1 + ts_rank_cd(to_tsvector('english', c.text), q.tsq, 32))
             * (CASE d.kind WHEN 'PRIMARY' THEN 1.6 WHEN 'RECORD' THEN 2.2 WHEN 'VERDICT' THEN 1.3 ELSE 1.0 END) / d."reliabilityTier")::float AS rank
    FROM "KbChunk" c
    JOIN "KbDocument" d ON d.id = c."documentId" AND d.status = 'READY'
    CROSS JOIN q
    WHERE to_tsvector('english', c.text) @@ q.tsq
    ORDER BY rank DESC
    LIMIT ${limit * 3}`;
  // At most two passages per document, so one long decision cannot crowd out the rest.
  const perDoc = new Map<string, number>();
  const out: Passage[] = [];
  for (const r of rows) {
    const n = perDoc.get(r.documentId) ?? 0;
    if (n >= 2) continue;
    perDoc.set(r.documentId, n + 1);
    out.push(r);
    if (out.length >= limit) break;
  }
  if (retrieveCache.size > 200) retrieveCache.clear();
  retrieveCache.set(cacheKey, { at: Date.now(), passages: out });
  return out;
}

/** A link to the passage: PDFs get a page anchor. */
export function passageUrl(p: Pick<Passage, 'url' | 'page'>): string | null {
  if (!p.url) return null;
  return p.page ? `${p.url}#page=${p.page}` : p.url;
}

export type WebResult = { url: string; title: string; snippet: string; published: string | null };
type WebOpts = { limit?: number; days?: number; exclude?: string[] };

const timeRange = (days: number) => (days <= 1 ? 'day' : days <= 7 ? 'week' : days <= 31 ? 'month' : 'year');

/**
 * Current web sources for a query (E128), for the agents: claims the knowledge base cannot
 * settle, such as reports of recent events. Tavily first (a search API made for agents, with the
 * relevant passage of each page); SearXNG when Tavily has no key, fails, runs out of credits or
 * finds nothing. One result per site, so one outlet cannot look like many. The caller cites them
 * by ref, never by model-written URL.
 */
export async function webSearch(query: string, opts: WebOpts = {}): Promise<WebResult[]> {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!q) return [];
  if (config.searchProvider() === 'tavily' && config.tavilyApiKey()) {
    const found = await tavilySearch(q, opts);
    if (found.length) return found;
  }
  return searxngSearch(q, opts);
}

/** One site per result, at most `limit`, skipping excluded URLs. */
function distinctSites(rows: WebResult[], opts: WebOpts): WebResult[] {
  const skip = new Set(opts.exclude ?? []);
  const seen = new Set<string>();
  const out: WebResult[] = [];
  for (const r of rows) {
    const host = hostOf(r.url);
    if (!r.url || skip.has(r.url) || seen.has(host)) continue;
    seen.add(host);
    out.push(r);
    if (out.length >= (opts.limit ?? 8)) break;
  }
  return out;
}

/** Tavily basic search: one credit a call. Each call is metered (Admin → LLM spend, model "tavily"). */
export async function tavilySearch(q: string, opts: WebOpts = {}): Promise<WebResult[]> {
  const started = Date.now();
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.tavilyApiKey()}` },
      body: JSON.stringify({ query: q, search_depth: 'basic', topic: 'general', time_range: timeRange(opts.days ?? 30), max_results: Math.min(20, (opts.limit ?? 8) + 6), include_answer: false, include_raw_content: false }),
      signal: AbortSignal.timeout(30_000),
    });
    // Out of credits (432), rate limited (429), a bad key: the caller falls back to SearXNG.
    if (!res.ok) return [];
    const body = (await res.json()) as { results?: { url: string; title?: string; content?: string; published_date?: string | null }[] };
    prisma.llmUsage.create({ data: { agent: 'web-search', model: 'tavily', inputTokens: 0, outputTokens: 0, costUsd: 0, ms: Date.now() - started } }).catch(() => {});
    return distinctSites((body.results ?? []).map((r) => ({ url: r.url, title: (r.title ?? '').slice(0, 200), snippet: (r.content ?? '').slice(0, 1200), published: r.published_date ?? null })), opts);
  } catch {
    return [];
  }
}

/** The collector's self-hosted metasearch, general and news engines together (E197). */
async function searxngSearch(q: string, opts: WebOpts): Promise<WebResult[]> {
  const days = opts.days ?? 30;
  const ask = (categories: string) => fetch(`${config.collectorUrl()}/collect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'searxng', params: { query: q, categories, time_range: timeRange(days) }, max_items: 20, max_age_days: days }),
    signal: AbortSignal.timeout(60_000),
  }).then((r) => r.json() as Promise<{ items?: { url: string; title?: string; text?: string; published?: string | null }[] }>).catch(() => ({ items: [] }));
  const [general, news] = await Promise.all([ask('general'), ask('news')]);
  const rows = [...(general.items ?? []), ...(news.items ?? [])].map((r) => ({ url: r.url, title: (r.title ?? '').slice(0, 200), snippet: (r.text ?? '').slice(0, 600), published: r.published ?? null }));
  return distinctSites(rows, opts);
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}
