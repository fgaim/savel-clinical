import { NextResponse } from 'next/server';
import { marked } from 'marked';
import { prisma } from '@/lib/prisma';
import { requireApiAuth } from '@/lib/require-auth';
import { config } from '@/lib/config';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth('CLINICIAN');
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const { id } = await params;
  const patient = await prisma.patient.findUnique({ where: { id } });
  const summary = await prisma.preVisitSummary.findFirst({ where: { patientId: id }, orderBy: { createdAt: 'desc' } });
  if (!patient || !summary) return NextResponse.json({ error: 'not found' }, { status: 404 });

  const bodyHtml = await marked.parse(summary.markdown);
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><style>
body { font-family: system-ui, sans-serif; font-size: 11pt; color: #0f172a; margin: 28px; line-height: 1.5; }
.banner { background: #fef3c7; border: 1px solid #f59e0b; color: #78350f; padding: 8px 12px; font-size: 9pt; font-weight: 600; margin-bottom: 18px; }
h1 { font-size: 16pt; margin: 0 0 4px; }
.meta { color: #475569; font-size: 9.5pt; margin-bottom: 18px; }
h3 { font-size: 12pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-top: 16px; }
a { color: #0f766e; text-decoration: none; }
</style></head>
<body>
<div class="banner">Research prototype. Synthetic data. Not for clinical use.</div>
<h1>Pre-Visit Summary: ${patient.givenName} ${patient.familyName} (${patient.syntheticId})</h1>
<div class="meta">Region: ${patient.region} · Generated: ${summary.createdAt.toISOString().slice(0, 16)} UTC · Model: ${summary.model} · Source-linked claims: ${summary.claimsLinked}</div>
${bodyHtml}
</body></html>`;

  try {
    const res = await fetch(`${config.pdfUrl()}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`WeasyPrint HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    return new NextResponse(buf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${patient.syntheticId}-previsit-summary.pdf"`,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: `PDF export unavailable: ${(e as Error).message}` }, { status: 503 });
  }
}
