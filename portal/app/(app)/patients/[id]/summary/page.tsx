import Link from 'next/link';
import { notFound } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { CheckCircle2, FileDown, FileText, RefreshCw, ShieldCheck } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { loadPatientSnapshot } from '@/clinical/db-sync';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import { detectFactConflicts, extractFactsDeterministic } from '@/clinical/extraction/extractor';
import { generatePreVisitSummary } from '@/clinical/summary/generator';
import { Badge, PageHeader, SectionPanel } from '@/components/ui';
import { Markdown } from '@/components/markdown';
import type { Prisma } from '@/generated/prisma/client';

export default async function PreVisitSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const patient = await prisma.patient.findUnique({ where: { id } });
  if (!patient) notFound();

  let latest = await prisma.preVisitSummary.findFirst({
    where: { patientId: id },
    orderBy: { createdAt: 'desc' },
  });

  if (!latest) {
    const snap = await loadPatientSnapshot(id);
    if (snap) {
      const flags = evaluatePatientRules(snap);
      const conflicts = snap.notes.flatMap((n) => detectFactConflicts(extractFactsDeterministic(n), snap));
      const res = await generatePreVisitSummary(snap, flags, conflicts, { useLlm: false });
      latest = await prisma.preVisitSummary.create({
        data: {
          patientId: id,
          markdown: res.markdown,
          claimsTotal: res.claimsTotal,
          claimsLinked: res.claimsLinked,
          claimsDropped: res.claimsDropped,
          sources: res.sources as unknown as Prisma.InputJsonValue,
          model: res.model,
          promptVersion: res.promptVersion,
          guardrailPassed: res.guardrailPassed,
        },
      });
    }
  }

  async function regenerate(formData: FormData) {
    'use server';
    const user = await requireAuth('CLINICIAN');
    const useLlm = formData.get('mode') === 'llm';
    const snap = await loadPatientSnapshot(id);
    if (!snap) return;
    const flags = evaluatePatientRules(snap);
    const conflicts = snap.notes.flatMap((n) => detectFactConflicts(extractFactsDeterministic(n), snap));
    const res = await generatePreVisitSummary(snap, flags, conflicts, { useLlm });
    await prisma.preVisitSummary.create({
      data: {
        patientId: id,
        markdown: res.markdown,
        claimsTotal: res.claimsTotal,
        claimsLinked: res.claimsLinked,
        claimsDropped: res.claimsDropped,
        sources: res.sources as unknown as Prisma.InputJsonValue,
        model: res.model,
        promptVersion: res.promptVersion,
        guardrailPassed: res.guardrailPassed,
        createdById: user.id,
      },
    });
    await audit(user.id, 'summary.generated', `patient:${id}`, { model: res.model, claimsLinked: res.claimsLinked, claimsDropped: res.claimsDropped });
    revalidatePath(`/patients/${id}/summary`);
  }

  const sources = ((latest?.sources ?? []) as { ref: string; url: string; label: string }[]);

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[
          { label: 'Patients', href: '/patients' },
          { label: patient.syntheticId, href: `/patients/${id}` },
          { label: 'Pre-Visit Summary' },
        ]}
        title={`Pre-Visit Summary · ${patient.givenName} ${patient.familyName}`}
        subtitle="Built strictly from structured timeline events and active flags. Every factual sentence links to its source; unsupported claims are dropped."
      >
        <form action={regenerate}>
          <input type="hidden" name="mode" value="llm" />
          <button type="submit" className="btn btn-primary">
            <RefreshCw className="h-4 w-4" />
            Regenerate via LMGuard
          </button>
        </form>
        <Link href={`/api/patients/${id}/summary/pdf`} className="btn">
          <FileDown className="h-4 w-4" />
          Export PDF
        </Link>
      </PageHeader>

      {latest && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="mr-1 h-3 w-3" />
              {latest.claimsLinked} source-linked claims ({latest.claimsDropped} unsupported dropped)
            </Badge>
            <Badge cls={latest.guardrailPassed ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/15 text-red-700'}>
              <ShieldCheck className="mr-1 h-3 w-3" />
              No-instruction guardrail: {latest.guardrailPassed ? 'PASS' : 'CHECK'}
            </Badge>
            <Badge cls="bg-muted text-muted-foreground">Model: {latest.model}</Badge>
            <Badge cls="bg-muted text-muted-foreground">Prompt v{latest.promptVersion}</Badge>
          </div>

          <SectionPanel icon={FileText} title="One-Page Pre-Visit Brief">
            <div className="prose prose-sm max-w-none dark:prose-invert">
              <Markdown>{latest.markdown}</Markdown>
            </div>
          </SectionPanel>

          <div className="panel p-5">
            <h2 className="mb-3 text-sm font-semibold">Linked Source References ({sources.length})</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {sources.map((s) => (
                <Link key={s.ref} href={s.url} className="flex items-center justify-between rounded border border-border px-3 py-2 text-xs hover:bg-muted/40">
                  <span className="font-mono font-semibold text-primary">{s.ref}</span>
                  <span className="truncate pl-2 text-muted-foreground">{s.label}</span>
                </Link>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
