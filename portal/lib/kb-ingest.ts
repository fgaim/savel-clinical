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

/**
 * Section titles of EMA product information (the QRD template: SmPC sections 1–10, the annexes,
 * labelling and package leaflet). PDFs carry no heading markup, so a line is a heading only when it
 * is one of these titles; a bare number is not ("4 years of age…" is body text).
 */
const QRD_SECTIONS: [string, string][] = [
  ['1', 'Name of the medicinal product'], ['2', 'Qualitative and quantitative composition'], ['3', 'Pharmaceutical form'], ['4', 'Clinical particulars'],
  ['4.1', 'Therapeutic indications'], ['4.2', 'Posology and method of administration'], ['4.3', 'Contraindications'], ['4.4', 'Special warnings and precautions for use'],
  ['4.5', 'Interaction with other medicinal products and other forms of interaction'], ['4.6', 'Fertility, pregnancy and lactation'], ['4.7', 'Effects on ability to drive and use machines'],
  ['4.8', 'Undesirable effects'], ['4.9', 'Overdose'], ['5', 'Pharmacological properties'], ['5.1', 'Pharmacodynamic properties'], ['5.2', 'Pharmacokinetic properties'],
  ['5.3', 'Preclinical safety data'], ['6', 'Pharmaceutical particulars'], ['6.1', 'List of excipients'], ['6.2', 'Incompatibilities'], ['6.3', 'Shelf life'],
  ['6.4', 'Special precautions for storage'], ['6.5', 'Nature and contents of container'], ['6.6', 'Special precautions for disposal'], ['7', 'Marketing authorisation holder'],
  ['8', 'Marketing authorisation number'], ['9', 'Date of first authorisation'], ['10', 'Date of revision of the text'],
];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, ' ').trim();

/** The section a heading line opens, or null: a Markdown heading, a QRD SmPC section, or an annex/labelling/leaflet part. */
export function headingOf(line: string): string | null {
  const l = line.trim();
  const md = l.match(/^#{1,4}\s+(.+)$/);
  if (md) return md[1]!.trim();
  const annex = l.match(/^ANNEX\s+(I{1,3}V?|IV)\b/);
  if (annex && l.length < 20) return `Annex ${annex[1]}`;
  if (/^A\.\s+LABELLING\b/.test(l)) return 'Labelling';
  if (/^B\.\s+PACKAGE LEAFLET\b/.test(l)) return 'Package leaflet';
  const num = l.match(/^(\d{1,2}(?:\.\d)?)\.?\s+(.{3,100})$/);
  if (!num) return null;
  const def = QRD_SECTIONS.find(([n, title]) => n === num[1] && norm(num[2]!).startsWith(norm(title)));
  return def ? `${def[0]}${def[0].includes('.') ? '' : '.'} ${def[1]}` : null;
}

/**
 * Split text into passages of ~TARGET chars on paragraph/sentence boundaries, keeping page numbers
 * and section headings. Sections are found by position and never change the text or the passage
 * boundaries, so re-sectioning a document keeps its passages (and every link to them).
 */
export function chunkText(text: string): { page: number | null; section: string | null; text: string }[] {
  const pages = text.includes('\f') ? text.split('\f') : [text];
  const paged = pages.length > 1;
  const out: { page: number | null; section: string | null; text: string }[] = [];
  let section: string | null = null;
  pages.forEach((pageText, i) => {
    const clean = pageText.replace(/-\n(\w)/g, '$1').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!clean) return;
    // Headings on this page, by offset.
    const heads: { at: number; name: string }[] = [];
    let off = 0;
    for (const line of clean.split('\n')) {
      const h = headingOf(line);
      if (h) heads.push({ at: off, name: h });
      off += line.length + 1;
    }
    const sectionAt = (pos: number) => heads.filter((h) => h.at <= pos).at(-1)?.name ?? section;
    let start = 0;
    while (start < clean.length) {
      let end = Math.min(clean.length, start + TARGET);
      if (end < clean.length) {
        const window = clean.slice(start + TARGET * 0.6, end);
        const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. '));
        if (cut > 0) end = start + Math.floor(TARGET * 0.6) + cut + 1;
      }
      const raw = clean.slice(start, end);
      // A passage belongs to the section it opens in, or to the last one that starts within its first lines (the most specific).
      const early = heads.filter((h) => h.at >= start && h.at < start + 200).at(-1);
      const own = early?.name ?? sectionAt(start);
      const piece = raw.replace(/^#{1,4}\s+/gm, '').replace(/\s+/g, ' ').trim();
      if (piece.length > 40) out.push({ page: paged ? i + 1 : null, section: own, text: piece });
      if (end >= clean.length) break;
      start = Math.max(end - OVERLAP, start + 1);
    }
    section = sectionAt(clean.length);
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
    // Same passages as before (only sections or pages differ): update in place, so every citation link to them keeps working.
    const existing = await prisma.kbChunk.findMany({ where: { documentId: id }, orderBy: { ordinal: 'asc' }, select: { id: true, text: true } });
    if (existing.length === chunks.length && existing.every((e, i) => e.text === chunks[i]!.text)) {
      await prisma.$transaction([
        ...existing.map((e, i) => prisma.kbChunk.update({ where: { id: e.id }, data: { section: chunks[i]!.section, page: chunks[i]!.page } })),
        prisma.kbDocument.update({ where: { id }, data: { pageCount, status: 'READY', error: null } }),
      ]);
      log.info({ id, chunks: chunks.length }, 'kb document re-sectioned in place');
      return { chunks: chunks.length };
    }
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
