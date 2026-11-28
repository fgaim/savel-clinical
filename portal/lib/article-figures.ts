/**
 * Article figures (E209 phase 2): the featured image and the images placed in the text as
 * ![Caption](figures/<name>). Kept in the database (ArticleFigure), re-encoded on the way in: no
 * metadata (location, camera), at most 2000 px wide; diagrams and maps stay PNG, photos become JPEG.
 * Each place that shows an article turns figures/<name> into its own address: the platform's
 * (members), the public site's (published articles), or the image itself, inline, in the PDF.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { prisma } from '@/lib/prisma';

export const FIGURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const FIGURE_MAX_BYTES = 15 * 1024 * 1024;
const MAX_WIDTH = 2000;
const EXT = /\.(png|jpe?g|webp|gif)$/i;

/** A figure's name as the text uses it: lowercase letters, digits and hyphens, with its extension. */
export function figureName(original: string): string {
  const base = path.basename(original).toLowerCase();
  const ext = base.match(EXT)?.[0].replace('.jpeg', '.jpg') ?? '.png';
  const stem = base.replace(EXT, '').normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'figure';
  return `${stem}${ext}`;
}

export function figureProblem(file: File | null): string | null {
  if (!file || !(file instanceof File) || file.size === 0) return 'Choose an image.';
  if (!FIGURE_TYPES.includes(file.type)) return 'Use a PNG, JPEG, WebP or GIF image.';
  if (file.size > FIGURE_MAX_BYTES) return 'The image is larger than 15 MB.';
  return null;
}

/** Re-encode an image for an article: metadata dropped, at most 2000 px wide. */
export async function processFigure(input: Buffer): Promise<{ mime: string; data: Uint8Array<ArrayBuffer>; width: number; height: number; bytes: number; hash: string }> {
  const img = sharp(input, { limitInputPixels: 80_000_000, animated: false }).rotate();
  const meta = await img.metadata();
  const resized = img.resize({ width: MAX_WIDTH, withoutEnlargement: true });
  // PNG and GIF are usually maps, charts and screenshots: lossless. Photos are JPEG.
  const lossless = meta.format === 'png' || meta.format === 'gif';
  const { data, info } = await (lossless ? resized.png({ compressionLevel: 9, palette: false }) : resized.flatten({ background: '#ffffff' }).jpeg({ quality: 86, mozjpeg: true })).toBuffer({ resolveWithObject: true });
  return { mime: lossless ? 'image/png' : 'image/jpeg', data: new Uint8Array(data), width: info.width, height: info.height, bytes: data.length, hash: createHash('sha256').update(data).digest('hex').slice(0, 16) };
}

/** The figures an article's text places: the names in ![…](figures/<name>). */
export function placedFigures(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(/!\[[^\]]*\]\(figures\/([^)\s]+)/g)].map((m) => m[1]))];
}

/**
 * The text with figures/<name> pointing to `base`/<name> (the platform's or the public site's figure
 * route), with `?v=<version>` when `version` knows the figure, so a replaced image is never served stale.
 */
export function withFigureUrls(markdown: string, base: string, version?: (name: string) => string | undefined): string {
  return markdown.replace(/\]\(figures\/([^)\s]+)/g, (_m, name: string) => {
    const v = version?.(name);
    return `](${base}/${encodeURIComponent(name)}${v ? `?v=${v}` : ''}`;
  });
}

/** The text with each figure inline as a data: URI (the PDF fetches nothing). An unknown figure is left out. */
export async function withEmbeddedFigures(articleId: string, markdown: string, extra: string[] = []): Promise<{ markdown: string; uri: (name: string) => string | null }> {
  const names = [...new Set([...placedFigures(markdown), ...extra])];
  const rows = names.length ? await prisma.articleFigure.findMany({ where: { articleId, name: { in: names } }, select: { name: true, mime: true, data: true } }) : [];
  const map = new Map(rows.map((r) => [r.name, `data:${r.mime};base64,${Buffer.from(r.data).toString('base64')}`]));
  const out = markdown.replace(/!\[([^\]]*)\]\(figures\/([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, alt: string, name: string) => (map.has(name) ? `![${alt}](${map.get(name)})` : `*[Figure not found: ${name}]*`));
  return { markdown: out, uri: (name) => map.get(name) ?? null };
}

/**
 * Import the images in an article's repository folder (articles/<slug>/figures/). New files are
 * added, changed files replace their figure, and a figure uploaded here under the same name is
 * never replaced. Figures are kept when their file is removed: published pages may still show them.
 */
export async function importFigures(articleId: string, folder: string): Promise<number> {
  const dir = path.join(folder, 'figures');
  if (!existsSync(dir)) return 0;
  let n = 0;
  for (const f of readdirSync(dir)) {
    if (!EXT.test(f) || f.startsWith('.')) continue;
    const raw = readFileSync(path.join(dir, f));
    const sourceHash = createHash('sha256').update(raw).digest('hex').slice(0, 16);
    const name = figureName(f);
    const existing = await prisma.articleFigure.findUnique({ where: { articleId_name: { articleId, name } }, select: { source: true, sourceHash: true } });
    if (existing && (existing.source === 'upload' || existing.sourceHash === sourceHash)) continue;
    const img = await processFigure(raw);
    await prisma.articleFigure.upsert({
      where: { articleId_name: { articleId, name } },
      create: { articleId, name, ...img, source: 'repo', sourceHash },
      update: { ...img, sourceHash },
    });
    n++;
  }
  return n;
}
