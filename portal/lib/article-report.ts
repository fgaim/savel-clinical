/**
 * Typeset articles (E209): one self-contained HTML document (inline CSS and logo, no external
 * assets) that renders to PDF through the WeasyPrint sidecar, in the same house style as briefs
 * (lib/report.ts) but made for sharing: no "internal" marking once an editor has approved it.
 */
import { Marked } from 'marked';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { markSvg } from '@/lib/brand';
import { byline } from '@/lib/articles';
import { withEmbeddedFigures } from '@/lib/article-figures';

// Raw HTML is shown as text. The article's own figures arrive inline (data: URIs) and are shown
// with their caption; any other image is a link: the PDF never fetches anything external.
const md = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ text, href }) => (href.startsWith('data:image/')
      ? `<span class="fig"><img src="${href}" alt="${escape(text)}">${text ? `<span class="cap">${escape(text)}</span>` : ''}</span>`
      : `<a href="${escape(href)}">${escape(text || href)}</a>`),
  },
});

function escape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export const ARTICLE_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const NAVY = '#0b1f3a';

const CSS = `
@page { size: A4; margin: 20mm 18mm 20mm;
  @bottom-left { content: string(doc); font: 7.5pt Inter, 'Noto Sans', sans-serif; color: #6b7280; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 7.5pt Inter, 'Noto Sans', sans-serif; color: #6b7280; } }
@page :first { margin-top: 0; }
* { box-sizing: border-box; }
html { string-set: doc attr(data-doc); }
body { font-family: 'Noto Serif', Georgia, 'Noto Sans Ethiopic', 'Noto Sans Arabic', serif; color: #1f2937; font-size: 10.5pt; line-height: 1.6; margin: 0; background: #fff; }
.wrap { max-width: 760px; margin: 0 auto; }
.banner { background: ${NAVY}; color: #fff; margin: 0 -18mm; padding: 14mm 18mm 10mm; }
.banner .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10mm; }
.banner .kicker { font: 600 8.5pt Inter, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #9fb6d6; }
.banner .kicker b { color: #fff; font-weight: 800; letter-spacing: 0.02em; text-transform: none; font-size: 10pt; }
.banner .kicker b i { font-style: normal; color: #12ad2b; }
.banner .draft { display: inline-block; margin-left: 2mm; padding: 0.4mm 2mm; border-radius: 1mm; background: #ffc726; color: ${NAVY}; letter-spacing: 0.08em; }
.banner h1 { font: 800 22pt/1.15 Inter, sans-serif; letter-spacing: -0.015em; margin: 5mm 0 3mm; }
.banner .dek { font: italic 12pt/1.45 'Noto Serif', Georgia, serif; color: rgba(255,255,255,0.92); margin: 0 0 4mm; }
.banner .by { font: 600 9pt Inter, sans-serif; color: #9fb6d6; margin: 0; }
.banner .by b { color: #fff; }
.banner .seal { flex: none; width: 24mm; height: 24mm; border-radius: 50%; background: #fff; display: flex; align-items: center; justify-content: center; }
.banner .seal svg { width: 17mm; height: 17mm; }
.stripe { display: flex; height: 2.2mm; margin: 0 -18mm 8mm; } .stripe i { flex: 1; } .stripe .g { background: #12ad2b; } .stripe .r { background: #ea0437; } .stripe .b { background: #4189dd; }
.body h1 { display: none; }
.body h2 { font: 700 13pt Inter, 'Noto Sans', sans-serif; color: ${NAVY}; margin: 8mm 0 3mm; padding-bottom: 1.2mm; border-bottom: 1.5px solid #12ad2b; break-after: avoid; }
.body h3 { font: 700 11pt Inter, 'Noto Sans', sans-serif; color: ${NAVY}; margin: 6mm 0 2mm; break-after: avoid; }
.body p { margin: 0 0 3mm; text-align: justify; hyphens: auto; }
.body ul, .body ol { padding-left: 5mm; margin: 2mm 0 3.5mm; } .body li { margin: 1.4mm 0; }
.body li::marker { color: #12ad2b; }
.body strong { color: #111827; }
.body a { color: #1d4ed8; text-decoration: none; }
.body blockquote { margin: 3mm 0; padding: 1mm 0 1mm 4mm; border-left: 2px solid #4189dd; color: #374151; font-style: italic; }
.body table { border-collapse: collapse; width: 100%; font: 8.5pt Inter, sans-serif; } .body th, .body td { border: 1px solid #e5e7eb; padding: 1.2mm 1.6mm; text-align: left; } .body th { background: #f5f8fc; }
.body hr { border: 0; border-top: 1px solid #e5e7eb; margin: 6mm 0; }
.fig { display: block; margin: 5mm 0; text-align: center; break-inside: avoid; }
.fig img { max-width: 100%; max-height: 120mm; }
.fig .cap { display: block; margin-top: 1.5mm; font: 8pt/1.4 Inter, 'Noto Sans', sans-serif; color: #4b5563; text-align: left; }
.featured { margin: 0 0 7mm; break-inside: avoid; }
.featured img { display: block; width: 100%; max-height: 110mm; object-fit: contain; }
.featured .cap { margin-top: 1.5mm; font: 8pt/1.4 Inter, 'Noto Sans', sans-serif; color: #4b5563; }
.featured .cap i { font-style: normal; color: #6b7280; }
.foot { margin-top: 9mm; padding-top: 2.5mm; border-top: 1px solid #e5e7eb; color: #6b7280; font: 7.5pt Inter, 'Noto Sans', sans-serif; }
`;

/** The article as a self-contained HTML page. Drafts carry a "Draft" mark until an editor approves them. */
export async function articleHtml(id: string): Promise<{ html: string; filename: string }> {
  const a = await prisma.article.findUniqueOrThrow({ where: { id } });
  const by = byline(a.authors);
  const date = ARTICLE_DATE.format(a.date);
  const draft = a.status !== 'APPROVED';
  const doc = `erena.fyi · ${a.title}`;
  const figs = await withEmbeddedFigures(a.id, a.markdown, a.imageName ? [a.imageName] : []);
  const featured = a.imageName ? figs.uri(a.imageName) : null;
  const html = `<!doctype html><html lang="${escape(a.lang)}" data-doc="${escape(doc)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escape(a.title)}</title><style>${CSS}</style></head><body><div class="wrap">
<header class="banner"><div class="row">
  <div>
    <div class="kicker"><b>erena<i>.</i>fyi</b> &nbsp;·&nbsp; Article${draft ? '<span class="draft">Draft</span>' : ''}</div>
    <h1>${escape(a.title)}</h1>
    ${a.dek ? `<p class="dek">${escape(a.dek)}</p>` : ''}
    <p class="by">By <b>${escape(by)}</b> &nbsp;·&nbsp; ${escape(date)}</p>
  </div>
  <div class="seal">${markSvg(64, 'role="img" aria-label="erena.fyi"')}</div>
</div></header>
<div class="stripe"><i class="g"></i><i class="r"></i><i class="b"></i></div>
${featured ? `<div class="featured"><img src="${featured}" alt="${escape(a.imageCaption ?? '')}">${a.imageCaption || a.imageCredit ? `<div class="cap">${escape(a.imageCaption ?? '')}${a.imageCredit ? ` <i>${escape(a.imageCredit)}</i>` : ''}</div>` : ''}</div>` : ''}
<div class="body">${await md.parse(figs.markdown)}</div>
<div class="foot">${draft ? 'Draft: not yet approved for distribution. Prepared by erena.fyi.' : 'Published by erena.fyi.'} Every source is linked in the text.</div>
</div></body></html>`;
  return { html, filename: `erena-${a.slug}` };
}

export async function articlePdf(id: string): Promise<{ pdf: ArrayBuffer; filename: string }> {
  const { html, filename } = await articleHtml(id);
  const res = await fetch(`${config.pdfUrl()}/convert`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ html }), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`PDF service: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return { pdf: await res.arrayBuffer(), filename };
}
