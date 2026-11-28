/**
 * The single seam for evidence retrieval (savel-core "Fabric" convention): every search
 * over the knowledge base goes through here. Postgres full-text search today (GIN index on
 * to_tsvector('english', text)); swapping in pgvector changes only this file. Public sources only
 * (spec §4.3): there is no web search.
 */
import { prisma } from '@/lib/prisma';

export type Passage = {
  chunkId: string;
  documentId: string;
  title: string;
  citation: string | null;
  citeKey: string | null;
  license: string | null;
  url: string | null;
  section: string | null;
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
  // passage that matches "tapering" and "adalimumab" beats one that only repeats "arthritis". Candidates
  // come from the distinctive words (in under a quarter of passages), common words still add a
  // little, and word proximity (cover density) breaks ties. Guidelines and product information rank up.
  // Uses `to_tsvector('english', c.text)` so Postgres uses the GIN index `KbChunk_fts_idx`.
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
    SELECT c.id AS "chunkId", c."documentId", d.title, d.citation, d."citeKey", d.license, d.url, c.section, d.kind::text AS kind, d."reliabilityTier" AS tier,
           c.page, c.text,
           ((SELECT sum(wt.idf) FROM wt WHERE to_tsvector('english', c.text) @@ wt.tq) / nullif((SELECT sum(idf) FROM wt), 0))::float AS match,
           ((SELECT sum(wt.idf) FROM wt WHERE to_tsvector('english', c.text) @@ wt.tq) * (1 + ts_rank_cd(to_tsvector('english', c.text), q.tsq, 32))
             * (CASE d.kind WHEN 'GUIDELINE' THEN 1.8 WHEN 'PRODUCT_INFO' THEN 1.5 WHEN 'LITERATURE' THEN 1.0 ELSE 1.1 END) / d."reliabilityTier")::float AS rank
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
