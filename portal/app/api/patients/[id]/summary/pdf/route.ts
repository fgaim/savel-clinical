import { Marked } from 'marked';
import { prisma } from '@/lib/prisma';
import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { config } from '@/lib/config';
import { markSvg } from '@/lib/brand';

// Model-written Markdown may contain raw HTML: render it as text (erena lib/report.ts convention).
const md = new Marked({ gfm: true, renderer: { html: ({ text }) => text.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!) } });
const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

/** The latest pre-visit brief as a one-page PDF (WeasyPrint sidecar). In-app links become absolute. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth('NURSE');
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const s = await prisma.preVisitSummary.findFirst({ where: { patientId: id }, orderBy: { createdAt: 'desc' }, include: { patient: true } });
  if (!s) return apiError(404, 'no brief');
  const p = s.patient;
  const body = (await md.parse(s.markdown)).replace(/href="\//g, `href="${config.appUrl()}/`);
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 18mm 16mm 18mm 16mm; @bottom-left { content: "Savel Clinical · synthetic data · not for clinical use"; font-size: 7.5pt; color: #64748b; } @bottom-right { content: counter(page) " / " counter(pages); font-size: 7.5pt; color: #64748b; } }
body { font-family: "Plus Jakarta Sans", system-ui, sans-serif; font-size: 10.5pt; color: #0f172a; line-height: 1.5; }
header { display: flex; align-items: center; gap: 10px; border-bottom: 2px solid #14b8a6; padding-bottom: 8px; margin-bottom: 14px; }
header .brand { font-weight: 700; font-size: 12pt; } header .brand span { color: #0d9488; }
h1 { font-size: 15pt; margin: 0 0 2px; } .meta { color: #475569; font-size: 9pt; margin-bottom: 14px; }
h3 { font-size: 11pt; margin: 14px 0 4px; color: #0f766e; } ul { margin: 0; padding-left: 16px; } li { margin: 3px 0; }
a { color: #0f766e; text-decoration: none; border-bottom: 1px dotted #5eead4; }
.verify { margin-top: 16px; padding: 8px 10px; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 6px; font-size: 8.5pt; color: #134e4a; }
</style></head><body>
<header>${markSvg(26)}<div class="brand">Savel <span>Clinical</span></div></header>
<h1>Pre-visit brief: ${esc(p.givenName)} ${esc(p.familyName)}</h1>
<div class="meta">${esc(p.syntheticId)} · ${esc(p.sex)} · born ${p.birthDate.toISOString().slice(0, 4)} · ${esc(p.region)} · RA since ${p.diagnosisDate.toISOString().slice(0, 4)} · prepared ${s.createdAt.toISOString().slice(0, 16).replace('T', ' ')} UTC</div>
${body}
<div class="verify">Every statement links to the data point it came from. ${s.claimsLinked} of ${s.claimsTotal} drafted claims kept after verification; ${s.claimsDropped} removed. Model ${esc(s.model)}, prompt ${esc(s.promptVersion)}.</div>
</body></html>`;
  try {
    const res = await fetch(`${config.pdfUrl()}/convert`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ html }), signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return apiError(502, 'PDF service unavailable');
    await audit(user.id, 'summary.pdf', `patient:${p.id}`, { summaryId: s.id });
    return new Response(await res.arrayBuffer(), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="pre-visit-${p.syntheticId}.pdf"` } });
  } catch {
    return apiError(502, 'PDF service unavailable');
  }
}
