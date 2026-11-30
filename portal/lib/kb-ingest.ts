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
/** Lower-case words, plural endings dropped ("Therapeutic indication" is the same title as "…indications"). */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ').map((w) => w.replace(/s$/, '')).join(' ');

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

type Passage = { page: number | null; section: string | null; text: string };

/** Passages of ~TARGET chars from one stretch of text, cut on paragraph or sentence boundaries, overlapping by OVERLAP. */
function split(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + TARGET);
    if (end < text.length) {
      const window = text.slice(start + TARGET * 0.6, end);
      const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. '));
      if (cut > 0) end = start + Math.floor(TARGET * 0.6) + cut + 1;
    }
    out.push(text.slice(start, end));
    if (end >= text.length) break;
    start = Math.max(end - OVERLAP, start + 1);
  }
  return out;
}

/**
 * Split text into passages of ~TARGET chars on paragraph/sentence boundaries, keeping page numbers
 * and sections. A passage never spans a heading: each section starts a passage of its own, so a short
 * section (4.3 Contraindications is often one paragraph) gets its own passage instead of disappearing
 * inside the one before it. A heading with nothing under it ("4. CLINICAL PARTICULARS" before 4.1)
 * joins the passage that follows.
 */
export function chunkText(text: string): Passage[] {
  const pages = text.includes('\f') ? text.split('\f') : [text];
  const paged = pages.length > 1;
  const out: Passage[] = [];
  let section: string | null = null;
  pages.forEach((pageText, i) => {
    const clean = pageText.replace(/-\n(\w)/g, '$1').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!clean) return;
    // The page in stretches, each under one section: the start (still in the section from the page before), then one per heading.
    const parts: { section: string | null; text: string }[] = [{ section, text: '' }];
    for (const line of clean.split('\n')) {
      const h = headingOf(line);
      const last = parts.at(-1)!;
      // A heading opens a stretch, unless the current one is only headings so far (it then takes the more specific section).
      if (h && last.text.trim() && !last.text.trim().split('\n').every((l) => headingOf(l))) parts.push({ section: h, text: `${line}\n` });
      else {
        if (h) last.section = h;
        last.text += `${line}\n`;
      }
    }
    for (const part of parts) {
      for (const raw of split(part.text.trim())) {
        const piece = raw.replace(/^#{1,4}\s+/gm, '').replace(/\s+/g, ' ').trim();
        if (piece.length > 40 || (piece && part.section !== section)) out.push({ page: paged ? i + 1 : null, section: part.section, text: piece });
      }
      section = part.section;
    }
  });
  return out;
}

/**
 * Where each earlier passage's text went after a re-chunk: the new passage that holds its start,
 * middle or end, else the one holding most of it (passages are whitespace-normalised slices of the same
 * text, so one is found unless the source text itself changed). Passages with no match are left out: a link to them opens the
 * document rather than an unrelated passage.
 */
export function carryOver(before: { id: string; text: string; aliases?: string[] }[], after: { id: string; text: string }[]): Map<string, string[]> {
  const moved = new Map<string, string[]>();
  for (const o of before) {
    const t = o.text;
    const mid = Math.max(0, Math.floor(t.length / 2) - 40);
    const probes = [t.slice(mid, mid + 80), t.slice(0, 80), t.slice(-80)].filter((p) => p.length >= 30);
    let hit = probes.map((p) => after.find((n) => n.text.includes(p))).find(Boolean);
    if (!hit) {
      // Cut up by the new boundaries (or led by a stray page number): the passage holding most of it, by short windows across the text.
      const len = Math.min(40, t.length - 8);
      const votes = new Map<(typeof after)[number], number>();
      const starts = len >= 24 ? [...Array(Math.floor((t.length - len) / 20) + 1).keys()].map((k) => k * 20).concat(t.length - len) : [];
      for (const at of starts) {
        const n = after.find((a) => a.text.includes(t.slice(at, at + len)));
        if (n) votes.set(n, (votes.get(n) ?? 0) + 1);
      }
      hit = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
    }
    if (hit) moved.set(hit.id, [...(moved.get(hit.id) ?? []), o.id, ...(o.aliases ?? [])]);
  }
  return moved;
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
    const existing = await prisma.kbChunk.findMany({ where: { documentId: id }, orderBy: { ordinal: 'asc' }, select: { id: true, text: true, aliases: true } });
    if (existing.length === chunks.length && existing.every((e, i) => e.text === chunks[i]!.text)) {
      await prisma.$transaction([
        ...existing.map((e, i) => prisma.kbChunk.update({ where: { id: e.id }, data: { section: chunks[i]!.section, page: chunks[i]!.page } })),
        prisma.kbDocument.update({ where: { id }, data: { pageCount, status: 'READY', error: null } }),
      ]);
      log.info({ id, chunks: chunks.length }, 'kb document re-sectioned in place');
      return { chunks: chunks.length };
    }
    // New passage boundaries: the earlier passages' IDs become aliases of the passages now holding their text, so links to them still land.
    const carried = await prisma.$transaction(async (tx) => {
      await tx.kbChunk.deleteMany({ where: { documentId: id } });
      const created = await tx.kbChunk.createManyAndReturn({ data: chunks.map((c, i) => ({ documentId: id, ordinal: i, page: c.page, section: c.section, text: c.text })), select: { id: true, text: true } });
      const moved = carryOver(existing, created);
      for (const [to, aliases] of moved) await tx.kbChunk.update({ where: { id: to }, data: { aliases: [...new Set(aliases)] } });
      await tx.kbDocument.update({ where: { id }, data: { text, pageCount, status: 'READY', error: null } });
      return [...moved.values()].reduce((n, a) => n + a.length, 0);
    }, { timeout: 60_000 });
    log.info({ id, chunks: chunks.length, pageCount, carried, before: existing.length }, 'kb document ingested');
    return { chunks: chunks.length };
  } catch (e) {
    const error = (e as Error).message.slice(0, 500);
    await prisma.kbDocument.update({ where: { id }, data: { status: 'FAILED', error } });
    log.warn({ id, error }, 'kb ingest failed');
    return { chunks: 0, error };
  }
}
