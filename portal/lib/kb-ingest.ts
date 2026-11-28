/**
 * Knowledge-base ingestion (erena lib/pipeline/kb.ts @462c769): fetch through the Python sidecar
 * (HTML or PDF → text, with page breaks), split into passages, store. Public sources only.
 */
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { createLogger } from '@/lib/logger';

const log = createLogger('kb');

const TARGET = 1400; // characters per passage
const OVERLAP = 200;

/** Split text into passages of ~TARGET chars on paragraph/sentence boundaries, keeping page numbers and section headings. */
export function chunkText(text: string): { page: number | null; section: string | null; text: string }[] {
  const pages = text.includes('\f') ? text.split('\f') : [text];
  const paged = pages.length > 1;
  const out: { page: number | null; section: string | null; text: string }[] = [];
  let section: string | null = null;
  pages.forEach((pageText, i) => {
    const clean = pageText.replace(/-\n(\w)/g, '$1').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!clean) return;
    let start = 0;
    while (start < clean.length) {
      let end = Math.min(clean.length, start + TARGET);
      if (end < clean.length) {
        const window = clean.slice(start + TARGET * 0.6, end);
        const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. '));
        if (cut > 0) end = start + Math.floor(TARGET * 0.6) + cut + 1;
      }
      const raw = clean.slice(start, end);
      // A Markdown heading in the passage names its section for the passages that follow.
      const heads = [...raw.matchAll(/^#{1,4}\s+(.+)$/gm)];
      const own = heads[0]?.[1]?.trim() ?? section;
      if (heads.length) section = heads.at(-1)![1]!.trim();
      const piece = raw.replace(/^#{1,4}\s+/gm, '').replace(/\s+/g, ' ').trim();
      if (piece.length > 40) out.push({ page: paged ? i + 1 : null, section: own, text: piece });
      if (end >= clean.length) break;
      start = Math.max(end - OVERLAP, start + 1);
    }
  });
  return out;
}

export async function ingestDocument(id: string): Promise<{ chunks: number; error?: string }> {
  const doc = await prisma.kbDocument.findUniqueOrThrow({ where: { id } });
  let text = doc.text;
  let pageCount = doc.pageCount;
  try {
    if (doc.url && !text) {
      const res = await fetch(`${config.pyUrl()}/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: doc.url, max_chars: 350_000 }), // product information runs to hundreds of pages; the first part holds the SmPC
        signal: AbortSignal.timeout(5 * 60_000),
      });
      const body = (await res.json()) as { item?: { text: string }; error?: string };
      if (!body.item?.text) throw new Error(body.error ?? 'no text extracted');
      text = body.item.text;
    }
    if (!text.trim()) throw new Error('document has no text');
    pageCount = text.includes('\f') ? text.split('\f').length : 0;
    const chunks = chunkText(text);
    await prisma.$transaction([
      prisma.kbChunk.deleteMany({ where: { documentId: id } }),
      prisma.kbChunk.createMany({ data: chunks.map((c, i) => ({ documentId: id, ordinal: i, page: c.page, section: c.section, text: c.text })) }),
      prisma.kbDocument.update({ where: { id }, data: { text, pageCount, status: 'READY', error: null } }),
    ]);
    log.info({ id, chunks: chunks.length, pageCount }, 'kb document ingested');
    return { chunks: chunks.length };
  } catch (e) {
    const error = (e as Error).message.slice(0, 500);
    await prisma.kbDocument.update({ where: { id }, data: { status: 'FAILED', error } });
    log.warn({ id, error }, 'kb ingest failed');
    return { chunks: 0, error };
  }
}
