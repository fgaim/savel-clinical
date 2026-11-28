/**
 * Clinical knowledge registry sync (spec §4.3): config/knowledge/sources.yaml → KbDocument rows.
 * EMA documents are fetched by URL in the worker (lib/kb-ingest.ts via the sidecar); PubMed
 * abstracts are fetched here through the sidecar and stored as text. Returns ids to ingest.
 * Public sources only; licence recorded per document.
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { createLogger } from '@/lib/logger';

const log = createLogger('knowledge');

const Doc = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  kind: z.enum(['GUIDELINE', 'PRODUCT_INFO', 'LITERATURE', 'REFERENCE']),
  citeKey: z.string(),
  url: z.string().url().optional(),
  pubmed_id: z.string().optional(),
  citation: z.string(),
  license: z.string(),
  tier: z.number().int().min(1).max(3).default(1),
});
const Registry = z.object({
  version: z.string(),
  documents: z.array(Doc),
  pubmed_topics: z.array(z.object({ topic: z.string(), query: z.string(), max: z.number().int().min(1).max(30) })).default([]),
  pubmed_license: z.string(),
});

type Article = { pmid: string; title: string; journal: string; year: string; authors: string[]; abstract: string; url: string; license: string };

function registry() {
  const c = [path.resolve(process.cwd(), 'config/knowledge/sources.yaml'), path.resolve(process.cwd(), '../config/knowledge/sources.yaml')];
  const f = c.find((p) => existsSync(p));
  return f ? Registry.parse(loadYaml(readFileSync(f, 'utf8'))) : null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** NCBI allows about 3 requests a second without a key: pace calls and retry a rate-limited one. */
async function pubmed(query: string, max: number): Promise<Article[]> {
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(1200 * (attempt + 1));
    const res = await fetch(`${config.pyUrl()}/pubmed/search?query=${encodeURIComponent(query)}&max_results=${max}`, { signal: AbortSignal.timeout(60_000) });
    if (res.ok) return ((await res.json()) as { articles: Article[] }).articles;
    if (attempt === 3) throw new Error(`pubmed ${res.status}`);
  }
  return [];
}

const articleText = (a: Article) => `# ${a.title}\n${a.authors.join(', ')}${a.authors.length >= 6 ? ' et al.' : ''}. ${a.journal}. ${a.year}. PMID ${a.pmid}.\n\n${a.abstract}`;

/** Upsert the registry. Documents whose source changed (or never ingested) are returned for ingestion. */
export async function syncClinicalKnowledge(): Promise<string[]> {
  const reg = registry();
  if (!reg) return [];
  const pending: string[] = [];
  for (const d of reg.documents) {
    const existing = await prisma.kbDocument.findUnique({ where: { id: d.id }, select: { url: true, status: true, text: true } });
    const data = { title: d.title, kind: d.kind, citeKey: d.citeKey, license: d.license, citation: d.citation, reliabilityTier: d.tier, lang: 'en', url: d.url ?? (d.pubmed_id ? `https://pubmed.ncbi.nlm.nih.gov/${d.pubmed_id}/` : null) };
    let text = existing?.text ?? '';
    if (d.pubmed_id && !text) {
      try {
        const [a] = await pubmed(`${d.pubmed_id}[uid]`, 1);
        if (a) text = articleText(a);
      } catch (e) { log.warn({ id: d.id, err: (e as Error).message }, 'pubmed fetch failed'); }
    }
    const changed = !existing || (d.url && existing.url !== d.url);
    await prisma.kbDocument.upsert({
      where: { id: d.id },
      create: { id: d.id, ...data, text, status: 'PENDING' },
      update: changed ? { ...data, text, status: 'PENDING', error: null } : { ...data, ...(text && !existing?.text ? { text, status: 'PENDING' } : {}) },
    });
    if (changed || existing?.status !== 'READY') pending.push(d.id);
  }
  for (const t of reg.pubmed_topics) {
    let articles: Article[] = [];
    try { articles = await pubmed(t.query, t.max); } catch (e) { log.warn({ topic: t.topic, err: (e as Error).message }, 'pubmed topic failed'); continue; }
    for (const a of articles) {
      const id = `pubmed-${a.pmid}`;
      const existing = await prisma.kbDocument.findUnique({ where: { id }, select: { status: true } });
      if (existing?.status === 'READY') continue;
      await prisma.kbDocument.upsert({
        where: { id },
        create: { id, title: a.title, kind: 'LITERATURE', citeKey: `PUBMED-${a.pmid}`, license: reg.pubmed_license, citation: `${a.authors[0] ?? ''}${a.authors.length > 1 ? ' et al.' : ''} ${a.journal}. ${a.year}. PMID ${a.pmid}.`, url: a.url, reliabilityTier: 2, text: articleText(a), status: 'PENDING', metadata: { topic: t.topic, pmid: a.pmid, year: a.year } },
        update: { text: articleText(a), status: 'PENDING' },
      });
      pending.push(id);
    }
  }
  log.info({ pending: pending.length }, 'knowledge registry synced');
  return pending;
}
