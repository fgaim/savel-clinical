/**
 * Articles (E209): long-form pieces written by the team. The first version is written in the
 * repository's articles/ folder (one folder per article: articles/<slug>/index.md, or a single
 * articles/<name>.md) with YAML front matter, and imported on every start by the seed. From then
 * on the platform holds the article: editors change it here, and an edit made here is never
 * overwritten by the file. An editor can take the repository's version deliberately.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { dump as dumpYaml, load as loadYaml } from 'js-yaml';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { createLogger } from '@/lib/logger';
import { figureName, importFigures } from '@/lib/article-figures';
import type { Article, Prisma } from '@/generated/prisma/client';

const log = createLogger('articles');

/** The byline when an article names no author. */
export const DEFAULT_BYLINE = 'Erena.fyi Editorial';

export const byline = (authors: string[]) => (authors.length ? authors.join(', ') : DEFAULT_BYLINE);

/** The articles folder: in the image (/app/articles) or the source tree (../articles from portal/). */
export function articlesDir(): string | null {
  const c = [path.resolve(process.cwd(), 'articles'), path.resolve(process.cwd(), '../articles')];
  return c.find((p) => existsSync(p) && statSync(p).isDirectory()) ?? null;
}

export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

const list = z.preprocess((v) => (v == null ? [] : Array.isArray(v) ? v : String(v).split(',')), z.array(z.coerce.string().trim().min(1)));
const day = z.preprocess((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/));

/** Front matter, as written in the repository (snake_case keys) or saved here. */
const FrontMatter = z.object({
  title: z.string().trim().min(3).max(300),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80).optional(),
  dek: z.string().trim().max(600).optional().nullable(),
  authors: list.optional(),
  date: day.optional(),
  lang: z.string().trim().min(2).max(10).optional(),
  topics: list.optional(),
  items: list.optional(),
  canonical_url: z.string().trim().url().optional().nullable(),
  /** The featured figure: figures/<name> in the article's folder. */
  image: z.string().trim().max(200).optional().nullable(),
  image_caption: z.string().trim().max(600).optional().nullable(),
  image_credit: z.string().trim().max(300).optional().nullable(),
}).passthrough();

export type ArticleFields = {
  slug: string; title: string; dek: string | null; authors: string[]; date: Date; lang: string;
  topics: string[]; itemIds: string[]; canonicalUrl: string | null; markdown: string;
  imageName: string | null; imageCaption: string | null; imageCredit: string | null;
};

/**
 * A Markdown file with YAML front matter, as article fields. The body's leading "# Title" line is
 * dropped: the title is shown in the banner. Without a date in the front matter, `fallbackDate`.
 */
export function parseArticle(text: string, fallbackSlug: string, fallbackDate: Date): ArticleFields {
  const m = text.replace(/^﻿/, '').replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error('no front matter (a --- block with at least a title)');
  const fm = FrontMatter.parse(loadYaml(m[1]) ?? {});
  const markdown = m[2].replace(/^\s*#\s+[^\n]*\n+/, '').trim();
  if (markdown.length < 20) throw new Error('the article has no body');
  return {
    slug: fm.slug ?? (slugify(fallbackSlug) || slugify(fm.title)),
    title: fm.title,
    dek: fm.dek || null,
    authors: fm.authors ?? [],
    date: fm.date ? new Date(`${fm.date}T00:00:00Z`) : new Date(`${fallbackDate.toISOString().slice(0, 10)}T00:00:00Z`),
    lang: fm.lang ?? 'en',
    topics: fm.topics ?? [],
    itemIds: fm.items ?? [],
    canonicalUrl: fm.canonical_url || null,
    markdown,
    imageName: fm.image ? figureName(fm.image.replace(/^\.?\/?figures\//, '')) : null,
    imageCaption: fm.image_caption || null,
    imageCredit: fm.image_credit || null,
  };
}

/** The article as a repository file: front matter, title and body (what Export .md downloads). */
export function articleFile(a: Pick<Article, 'slug' | 'title' | 'dek' | 'authors' | 'date' | 'lang' | 'topics' | 'itemIds' | 'canonicalUrl' | 'markdown' | 'imageName' | 'imageCaption' | 'imageCredit'>): string {
  const fm: Record<string, unknown> = { title: a.title, slug: a.slug };
  if (a.dek) fm.dek = a.dek;
  if (a.authors.length) fm.authors = a.authors; // none: the default byline
  fm.date = a.date.toISOString().slice(0, 10);
  fm.lang = a.lang;
  if (a.topics.length) fm.topics = a.topics;
  if (a.itemIds.length) fm.items = a.itemIds;
  if (a.canonicalUrl) fm.canonical_url = a.canonicalUrl;
  if (a.imageName) fm.image = `figures/${a.imageName}`;
  if (a.imageCaption) fm.image_caption = a.imageCaption;
  if (a.imageCredit) fm.image_credit = a.imageCredit;
  return `---\n${dumpYaml(fm, { lineWidth: -1 })}---\n\n# ${a.title}\n\n${a.markdown.trim()}\n`;
}

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** An article file, and its folder when it has one (figures live in <folder>/figures/). */
type RepoFile = { rel: string; abs: string; fallback: string; folder: string | null };

/** Article files: articles/<folder>/index.md, and articles/<name>.md. */
function repoFiles(dir: string): RepoFile[] {
  const out: RepoFile[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name.startsWith('_')) continue;
    if (e.isDirectory()) {
      const abs = path.join(dir, e.name, 'index.md');
      if (existsSync(abs)) out.push({ rel: `${e.name}/index.md`, abs, fallback: e.name, folder: path.join(dir, e.name) });
    } else if (e.isFile() && e.name.endsWith('.md') && !/^readme\.md$/i.test(e.name)) {
      out.push({ rel: e.name, abs: path.join(dir, e.name), fallback: e.name.replace(/\.md$/, '').replace(/^\d{8}-/, ''), folder: null });
    }
  }
  return out;
}

/** The repository copy of an article now, if it still exists, and whether it differs from what was imported. */
export function repoCopy(a: Pick<Article, 'sourcePath' | 'sourceHash'>): { text: string; hash: string; changed: boolean } | null {
  const dir = articlesDir();
  if (!dir || !a.sourcePath) return null;
  const abs = path.resolve(dir, a.sourcePath);
  if (!abs.startsWith(dir + path.sep) || !existsSync(abs)) return null;
  const text = readFileSync(abs, 'utf8');
  const hash = hashOf(text);
  return { text, hash, changed: hash !== a.sourceHash };
}

const fieldsData = (f: ArticleFields): Prisma.ArticleUncheckedUpdateInput => ({
  title: f.title, dek: f.dek, authors: f.authors, date: f.date, lang: f.lang, topics: f.topics, itemIds: f.itemIds, canonicalUrl: f.canonicalUrl, markdown: f.markdown,
  imageName: f.imageName, imageCaption: f.imageCaption, imageCredit: f.imageCredit,
});

/**
 * Import the repository's articles (on every start, from the seed; safe to re-run). A new file
 * becomes a draft. A changed file updates its article only if nobody has edited the article here;
 * otherwise the article page says the repository copy differs. Unchanged files are skipped, and a
 * file that cannot be read is logged and skipped, never stopping the start.
 */
export async function importArticles(): Promise<{ created: number; updated: number; kept: number; failed: number; figures: number }> {
  const n = { created: 0, updated: 0, kept: 0, failed: 0, figures: 0 };
  const dir = articlesDir();
  if (!dir) return n;
  for (const f of repoFiles(dir)) {
    try {
      const text = readFileSync(f.abs, 'utf8');
      const hash = hashOf(text);
      const fields = parseArticle(text, f.fallback, statSync(f.abs).mtime);
      const existing = await prisma.article.findUnique({ where: { slug: fields.slug }, select: { id: true, sourceHash: true, editedAt: true } });
      // Figures are images, not text: new and changed files are taken whatever happened to the text.
      const figures = async (id: string) => { if (f.folder) n.figures += await importFigures(id, f.folder); };
      if (!existing) {
        const a = await prisma.article.create({ data: { ...fields, sourcePath: f.rel, sourceHash: hash } });
        await figures(a.id);
        n.created++;
        continue;
      }
      await figures(existing.id);
      if (existing.sourceHash === hash) {
        continue;
      } else if (existing.editedAt) {
        n.kept++; // edited here: the platform's text wins; the page offers the repository's version
      } else {
        // The text changed, so an earlier approval no longer covers it.
        await prisma.article.update({ where: { id: existing.id }, data: { ...fieldsData(fields), sourcePath: f.rel, sourceHash: hash, status: 'DRAFT', approvedById: null, approvedAt: null } });
        n.updated++;
      }
    } catch (e) {
      n.failed++;
      log.warn({ file: f.rel, err: (e as Error).message }, 'article not imported');
    }
  }
  return n;
}

/** Replace an article with its repository copy (an editor's choice); it follows the file again from then on. */
export async function takeRepoCopy(id: string): Promise<boolean> {
  const a = await prisma.article.findUniqueOrThrow({ where: { id }, select: { slug: true, sourcePath: true, sourceHash: true, date: true } });
  const repo = repoCopy(a);
  if (!repo) return false;
  const fields = parseArticle(repo.text, a.slug, a.date);
  const dir = articlesDir();
  if (dir && a.sourcePath?.endsWith('/index.md')) await importFigures(id, path.dirname(path.resolve(dir, a.sourcePath)));
  await prisma.article.update({
    where: { id },
    // The slug stays: links to the article keep working.
    data: { ...fieldsData(fields), sourceHash: repo.hash, editedById: null, editedAt: null, status: 'DRAFT', approvedById: null, approvedAt: null },
  });
  return true;
}

// ------------------------------------------------------------------ cited links

export type LinkResult = { url: string; status: number | null; ok: boolean | null; note: string };
export type LinkReport = { checkedAt: string; results: LinkResult[] };

/** Every http(s) link the article cites, once each, in order of appearance. */
export function citedUrls(markdown: string): string[] {
  const urls = [...markdown.matchAll(/\]\((https?:\/\/[^)\s]+(?:\([^)\s]*\)[^)\s]*)*)\)/g)].map((m) => m[1]);
  return [...new Set(urls)];
}

/** Hosts a link check never requests: this machine, the private network, the stack's own services. */
function privateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h.includes('.') || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  return h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80');
}

const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** Request one link as a browser would. Sites that refuse automated requests are flagged for a person to open, not as broken. */
async function checkOne(url: string): Promise<LinkResult> {
  try {
    const u = new URL(url);
    if (privateHost(u.hostname)) return { url, status: null, ok: false, note: 'Not a public address' };
    const res = await fetch(u, { redirect: 'follow', headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/pdf,*/*' }, signal: AbortSignal.timeout(15_000) });
    await res.body?.cancel().catch(() => {});
    if (res.status >= 200 && res.status < 300 && res.status !== 202) return { url, status: res.status, ok: true, note: 'Reachable' };
    if (res.status === 404 || res.status === 410) return { url, status: res.status, ok: false, note: 'Page not found' };
    if ([202, 401, 403, 405, 406, 429].includes(res.status)) return { url, status: res.status, ok: null, note: 'The site refuses automated checks: open it in a browser' };
    return { url, status: res.status, ok: res.status < 400 ? true : false, note: res.status < 400 ? 'Reachable' : `HTTP ${res.status}` };
  } catch (e) {
    const timeout = (e as Error).name === 'TimeoutError';
    return { url, status: null, ok: null, note: timeout ? 'No answer within 15 seconds: open it in a browser' : 'Could not connect: open it in a browser' };
  }
}

/** Check every cited link (six at a time) and keep the result on the article. */
export async function checkLinks(id: string): Promise<LinkReport> {
  const a = await prisma.article.findUniqueOrThrow({ where: { id }, select: { markdown: true } });
  const urls = citedUrls(a.markdown);
  const results: LinkResult[] = new Array(urls.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(6, urls.length) }, async () => {
    while (next < urls.length) {
      const i = next++;
      results[i] = await checkOne(urls[i]);
    }
  }));
  const report: LinkReport = { checkedAt: new Date().toISOString(), results };
  await prisma.article.update({ where: { id }, data: { linkReport: report as unknown as Prisma.InputJsonValue } });
  return report;
}
