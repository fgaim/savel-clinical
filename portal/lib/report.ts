/**
 * Typeset brief reports: one self-contained HTML document (inline CSS and logo, no external
 * assets) that renders to PDF through the WeasyPrint sidecar. briefView() is shared with the
 * in-app brief page so both show the same banner, numbers and narratives.
 */
import { Marked } from 'marked';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { computeRadar } from '@/lib/pipeline/radar';
import { PAST_INTROS, SECTION, archiveEnd, briefIntro } from '@/lib/pipeline/brief';
import { markSvg } from '@/lib/brand';
import type { Brief } from '@/generated/prisma/client';

// Model-written Markdown may contain raw HTML or external images: render them as text/links, never as external fetches.
const md = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ text, href }) => `<a href="${escape(href)}">${escape(text || href)}</a>`,
  },
});

function escape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Period covered by a brief, matching how it was built. */
function period(b: Pick<Brief, 'kind' | 'date' | 'createdAt' | 'archive'>): { start: Date; end: Date } {
  const end = b.archive ? archiveEnd(b.date) : b.createdAt;
  return { start: new Date(end.getTime() - (b.kind === 'DAILY' ? 1 : 7) * 86_400_000 + (b.archive ? 1 : 0)), end };
}

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** In the order the team acts on them; Needs fact-check last (a call to check, not yet to act). */
export const GLANCE = [
  { key: 'rebut', label: 'Rebut', color: '#f59e0b' },
  { key: 'flag', label: 'Flag', color: '#ef4444' },
  { key: 'amplify', label: 'Amplify', color: '#10b981' },
  { key: 'check', label: 'Check', color: '#0ea5e9' },
] as const;

export type BriefView = Awaited<ReturnType<typeof briefView>>;

/**
 * Which sections of a brief each tile counts: today's headings (lib/pipeline/brief.ts SECTION), and
 * the "Name: description" headings of earlier briefs by the name before the colon (the first
 * briefs said Push, Report and Research).
 */
const LEGACY_OF: Record<(typeof GLANCE)[number]['key'], string[]> = { rebut: ['Rebut'], flag: ['Flag', 'Report'], amplify: ['Amplify', 'Push'], check: ['Needs fact-check', 'Research'] };
/** Headings of briefs written by v0.1.28, between the two "Name: …" styles. */
const STATEMENT_OF: Record<(typeof GLANCE)[number]['key'], string> = { rebut: 'These false or misleading claims need an answer', flag: 'These abusive posts should be reported', amplify: 'This accurate reporting is worth sharing', check: 'These claims still need checking' };
const isSection = (key: (typeof GLANCE)[number]['key'], heading: string) =>
  SECTION.some((s) => s.key === key && s.title === heading) || heading === STATEMENT_OF[key] || LEGACY_OF[key].some((n) => heading.startsWith(`${n}:`));

/** A listed post: a list line that links to it ("- **Who**: … [Original post](…)", "- [what](…)", "- **[title](…)**"). A thread's header names the post a thread is under, not a post of its own. */
const isPostLine = (l: string) => /^\s*- .*\]\(https?:\/\//.test(l) && !/^- \d+ comments? under /.test(l);

/**
 * A brief's numbers are the posts it lists under each section (isPostLine): what a reader of the brief or its
 * PDF sees, whenever they read it, and not the live system, which moves on after the brief is out.
 */
export function briefCounts(markdown: string): Record<(typeof GLANCE)[number]['key'], number> {
  const sections = markdown.split(/^## /m).slice(1);
  const count = (key: (typeof GLANCE)[number]['key']) => sections
    .filter((s) => isSection(key, s.split('\n')[0].trim()))
    .reduce((n, s) => n + s.split('\n').filter(isPostLine).length, 0);
  return { rebut: count('rebut'), flag: count('flag'), amplify: count('amplify'), check: count('check') };
}

/** The brief's "what it is based on" line, in every form briefs have used (it reads "Based on 58 relevant posts and 81 comments on them." now). */
export const BASIS_LINE = /^[_*]((?:Based on |\d+ relevant items)[^\n]*?)[_*]$/m; // _…_ as written, *…* once saved from the editor; any wording an editor gives it

export async function briefView(briefId: string) {
  const b = await prisma.brief.findUniqueOrThrow({ where: { id: briefId } });
  const { start, end } = period(b);
  const { rebut, check, flag, amplify } = briefCounts(b.markdown);
  const radar = await computeRadar(b.kind === 'DAILY' ? 4 : 8, end);
  const daily = b.kind === 'DAILY';
  return {
    brief: b,
    kindWord: daily ? 'Daily' : 'Weekly',
    label: daily ? 'Daily brief' : 'Weekly digest',
    dateLine: daily ? DAY.format(b.date) : `Week of ${SHORT.format(start)} – ${SHORT.format(end)} ${end.getUTCFullYear()}`,
    dateStr: b.date.toISOString().slice(0, 10),
    /** What the brief is (older briefs, written before it was in the Markdown, get it too). */
    intro: briefIntro(b.kind),
    /** Briefs before the executive-summary format opened with a "Theme:" line. */
    theme: b.markdown.match(/^Theme:\s*(.+)$/m)?.[1]?.trim() ?? null,
    // The title, intro and theme are shown in the banner; the item-count line under the title too.
    body: [briefIntro(b.kind), ...PAST_INTROS].reduce((m, t) => m.replace(t, ''), b.markdown).replace(/^# .*$/m, '').replace(/^Theme:.*$/m, '').replace(BASIS_LINE, '')
      // Older briefs carried a system apology when the summary failed; readers never see it.
      .replace(/^## Editor's brief\n+_The editor brief could not be generated[^\n]*_\n*/m, ''),
    counts: { rebut, flag, amplify, check } as Record<(typeof GLANCE)[number]['key'], number>,
    /** What the brief is based on, said once above the tiles: the brief's own line, as written or edited (none if an editor removed it). */
    basis: b.markdown.match(BASIS_LINE)?.[1] ?? null,
    moving: radar.filter((r) => r.trend !== 'steady').slice(0, 8),
  };
}

const NAVY = '#0b1f3a';

const CSS = `
@page { size: A4; margin: 18mm 16mm 20mm;
  @bottom-left { content: string(doc); font: 7.5pt Inter, 'Noto Sans', sans-serif; color: #6b7280; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 7.5pt Inter, 'Noto Sans', sans-serif; color: #6b7280; } }
@page :first { margin-top: 0; @bottom-left { content: "Internal briefing · not for distribution"; } }
* { box-sizing: border-box; }
html { string-set: doc attr(data-doc); }
body { font-family: 'Noto Serif', Georgia, 'Noto Sans Ethiopic', 'Noto Sans Arabic', serif; color: #1f2937; font-size: 10.5pt; line-height: 1.55; margin: 0; background: #fff; }
.sans, h2, h3, .glance, .box, .meta, .foot { font-family: Inter, 'Noto Sans', 'Noto Sans Ethiopic', sans-serif; }
.wrap { max-width: 820px; margin: 0 auto; }
/* Full-bleed banner on the first page (the page has side margins; the banner reaches past them). */
.banner { background: ${NAVY}; color: #fff; margin: 0 -16mm; padding: 13mm 16mm 9mm; position: relative; }
.banner .row { display: flex; justify-content: space-between; align-items: center; gap: 10mm; }
.banner .kicker { font: 600 8.5pt Inter, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #9fb6d6; }
.banner .kicker b { color: #fff; font-weight: 800; letter-spacing: 0.02em; text-transform: none; font-size: 10pt; }
.banner .kicker b i { font-style: normal; color: #12ad2b; }
.banner h1 { font: 800 27pt/1.08 Inter, sans-serif; letter-spacing: -0.02em; margin: 4mm 0 2mm; }
.banner h1 span { color: #ffc726; }
.banner .date { font: 600 11pt Inter, sans-serif; margin: 0; }
.banner .tag { font: 8.5pt Inter, sans-serif; color: #9fb6d6; margin: 2.5mm 0 0; }
.banner .seal { flex: none; width: 30mm; height: 30mm; border-radius: 50%; background: #fff; display: flex; align-items: center; justify-content: center; }
.banner .seal svg { width: 21mm; height: 21mm; }
.stripe { display: flex; height: 2.2mm; margin: 0 -16mm; } .stripe i { flex: 1; } .stripe .g { background: #12ad2b; } .stripe .r { background: #ea0437; } .stripe .b { background: #4189dd; }
.lead { font: italic 14.5pt/1.4 'Noto Serif', Georgia, serif; color: #111827; margin: 9mm 0 2mm; }
.intro { font: 10pt/1.5 Inter, 'Noto Sans', sans-serif; color: #374151; margin: 7mm 0 3mm; }
.lead + .intro { margin-top: 3mm; }
.meta { color: #6b7280; font-size: 8.5pt; margin: 0 0 6mm; }
.stripe + .meta { margin-top: 7mm; }
.glance { display: flex; gap: 3mm; margin: 0 0 7mm; }
.tile { flex: 1; border: 1px solid #e5e7eb; border-top-width: 3px; border-radius: 2mm; padding: 2.5mm 3mm; }
.tile .n { font-size: 17pt; font-weight: 700; color: #111827; line-height: 1.1; }
.tile .l { font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.07em; color: #6b7280; }
.box { border-left: 3px solid #4189dd; background: #f5f8fc; padding: 3mm 4mm; margin: 0 0 7mm; break-inside: avoid; }
.box h3 { margin: 0 0 1mm; font-size: 9.5pt; font-weight: 700; color: ${NAVY}; }
.box table { width: 100%; border-collapse: collapse; font-size: 8.5pt; line-height: 1.25; }
.box td { padding: 0.6mm 1mm; border-top: 1px solid #e3e9f2; }
.trend { font-weight: 700; text-transform: capitalize; } .trend.rising { color: #dc2626; } .trend.new { color: #7c3aed; } .trend.fading { color: #0284c7; }
.body h1 { display: none; }
.body h2 { font-size: 12.5pt; color: ${NAVY}; margin: 7mm 0 2.5mm; padding-bottom: 1.2mm; border-bottom: 1.5px solid #12ad2b; break-after: avoid; }
.body h3 { font-size: 10.5pt; color: ${NAVY}; margin: 5mm 0 1.5mm; }
.body p { margin: 0 0 2.5mm; }
.body ul { padding-left: 4.5mm; margin: 1.5mm 0 3mm; } .body li { margin: 1.6mm 0; break-inside: avoid; }
.body li::marker { color: #12ad2b; }
.body strong { color: #111827; }
.body a { color: #1d4ed8; text-decoration: none; }
.body em { color: #4b5563; } .body code { font-family: Inter, sans-serif; background: #f3f4f6; padding: 0 1mm; border-radius: 1mm; font-size: 8.5pt; }
.body table { border-collapse: collapse; width: 100%; font: 8.5pt Inter, sans-serif; } .body th, .body td { border: 1px solid #e5e7eb; padding: 1.2mm 1.6mm; text-align: left; } .body th { background: #f5f8fc; }
.foot { margin-top: 8mm; padding-top: 2.5mm; border-top: 1px solid #e5e7eb; color: #6b7280; font-size: 7.5pt; }
`;

export async function reportHtml(briefId: string): Promise<{ html: string; filename: string; title: string }> {
  const v = await briefView(briefId);
  const b = v.brief;
  const doc = `erena.fyi · ${v.label} · ${v.dateStr}`;
  const html = `<!doctype html><html lang="en" data-doc="${escape(doc)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escape(doc)}</title><style>${CSS}</style></head><body><div class="wrap">
<header class="banner"><div class="row">
  <div>
    <div class="kicker"><b>erena<i>.</i>fyi</b> &nbsp;·&nbsp; Situation brief</div>
    <h1>${v.kindWord === 'Daily' ? 'Daily <span>Brief</span>' : 'Weekly <span>Digest</span>'}</h1>
    <p class="date">${escape(v.dateLine)}</p>
  </div>
  <div class="seal">${markSvg(80, 'role="img" aria-label="erena.fyi"')}</div>
</div></header>
<div class="stripe"><i class="g"></i><i class="r"></i><i class="b"></i></div>
${v.theme ? `<p class="lead">${escape(v.theme)}</p>` : ''}
<p class="intro">${escape(v.intro)}</p>
${v.basis ? `<p class="meta">${escape(v.basis)}</p>` : ''}
<div class="glance">${GLANCE.map((g) => `<div class="tile" style="border-top-color:${g.color}"><div class="n">${v.counts[g.key]}</div><div class="l">${g.label}</div></div>`).join('')}</div>
${v.moving.length && b.kind === 'DAILY' ? `<div class="box"><h3>Narratives on the move</h3><table>${v.moving.map((r) => `<tr><td>${escape(r.title)}</td><td class="trend ${r.trend}">${r.trend}</td><td>${r.weekly.at(-1)} this week · ${r.sources} source${r.sources === 1 ? '' : 's'}</td></tr>`).join('')}</table></div>` : ''}
<div class="body">${await md.parse(v.body)}</div>
<div class="foot">Prepared by erena.fyi from public sources. Assessments are preliminary. Internal, not for distribution.</div>
</div></body></html>`;
  return { html, filename: `erena-${b.kind === 'DAILY' ? 'daily' : 'weekly'}-${v.dateStr}`, title: `${v.label} · ${v.dateStr}` };
}

export async function reportPdf(briefId: string): Promise<{ pdf: ArrayBuffer; filename: string }> {
  const { html, filename } = await reportHtml(briefId);
  const res = await fetch(`${config.pdfUrl()}/convert`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ html }), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`PDF service: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return { pdf: await res.arrayBuffer(), filename };
}
