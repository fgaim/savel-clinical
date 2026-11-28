/**
 * Single seam for knowledge-base passage retrieval (adapted from erena.fyi).
 * Uses Postgres full-text search with IDF-inspired ranking and reliability-tier weighting.
 * Swapping in pgvector later changes only this file.
 */
import { prisma } from '@/lib/prisma';

export type Passage = {
  chunkId: string;
  documentId: string;
  slug: string;
  title: string;
  citation: string;
  url: string | null;
  sourceType: string;
  license: string;
  tier: number;
  section: string | null;
  page: number | null;
  text: string;
  rank: number;
};

export async function retrieve(query: string, limit = 6): Promise<Passage[]> {
  const q = query.trim().slice(0, 1000);
  if (!q) return [];

  const rows = await prisma.$queryRaw<Passage[]>`
    WITH tsq AS (
      SELECT websearch_to_tsquery('english', ${q}) AS q_and,
             plainto_tsquery('english', ${q}) AS q_plain
    )
    SELECT c.id AS "chunkId",
           c."documentId",
           d.slug,
           d.title,
           d.citation,
           d.url,
           d."sourceType"::text AS "sourceType",
           d.license,
           d."reliabilityTier" AS tier,
           c.section,
           c.page,
           c.text,
           (ts_rank_cd(to_tsvector('english', c.text || ' ' || d.title), COALESCE(NULLIF(tsq.q_and, ''::tsquery), tsq.q_plain), 32)
             * (CASE d."sourceType" WHEN 'EULAR_GUIDELINE' THEN 1.6 WHEN 'EMA_SMPC' THEN 1.5 ELSE 1.0 END)
             / GREATEST(d."reliabilityTier", 1))::float AS rank
    FROM "KbChunk" c
    JOIN "KbDocument" d ON d.id = c."documentId" AND d.status = 'READY'
    CROSS JOIN tsq
    WHERE to_tsvector('english', c.text || ' ' || d.title) @@ COALESCE(NULLIF(tsq.q_and, ''::tsquery), tsq.q_plain)
    ORDER BY rank DESC
    LIMIT ${limit * 3}
  `;

  if (rows.length > 0) {
    return capPerDoc(rows, limit);
  }

  // Fallback keyword overlap when strict websearch_to_tsquery returns 0 (e.g. long natural-language clinical questions)
  const terms = [...new Set(q.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length >= 3))].slice(0, 10);
  if (!terms.length) return [];
  const orQuery = terms.join(' | ');
  const fallbackRows = await prisma.$queryRaw<Passage[]>`
    SELECT c.id AS "chunkId",
           c."documentId",
           d.slug,
           d.title,
           d.citation,
           d.url,
           d."sourceType"::text AS "sourceType",
           d.license,
           d."reliabilityTier" AS tier,
           c.section,
           c.page,
           c.text,
           (ts_rank_cd(to_tsvector('english', c.text || ' ' || d.title), to_tsquery('english', ${orQuery}), 32)
             * (CASE d."sourceType" WHEN 'EULAR_GUIDELINE' THEN 1.6 WHEN 'EMA_SMPC' THEN 1.5 ELSE 1.0 END)
             / GREATEST(d."reliabilityTier", 1))::float AS rank
    FROM "KbChunk" c
    JOIN "KbDocument" d ON d.id = c."documentId" AND d.status = 'READY'
    WHERE to_tsvector('english', c.text || ' ' || d.title) @@ to_tsquery('english', ${orQuery})
    ORDER BY rank DESC
    LIMIT ${limit * 3}
  `;
  return capPerDoc(fallbackRows, limit);
}

function capPerDoc(rows: Passage[], limit: number): Passage[] {
  const perDoc = new Map<string, number>();
  const out: Passage[] = [];
  for (const r of rows) {
    const n = perDoc.get(r.documentId) ?? 0;
    if (n >= 2) continue;
    perDoc.set(r.documentId, n + 1);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

export function passageUrl(p: Pick<Passage, 'url' | 'page' | 'slug'>): string {
  if (p.url) return p.page ? `${p.url}#page=${p.page}` : p.url;
  return `/knowledge/${p.slug}`;
}
