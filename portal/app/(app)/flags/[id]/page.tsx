import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { BookOpen, CheckCircle2, MessageSquare, Scale, Sparkles, XCircle } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { Badge, PageHeader, SectionPanel, SeverityBadge } from '@/components/ui';
import { writeText } from '@/lib/llm';
import { resolvePrompt } from '@/lib/prompts';
import { ensureClinicalPromptsRegistered } from '@/clinical/prompts';

export default async function FlagDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const flag = await prisma.clinicalFlag.findUnique({
    where: { id },
    include: {
      patient: true,
      reviewedBy: { select: { name: true, email: true } },
      comments: { include: { author: { select: { name: true, email: true } } }, orderBy: { createdAt: 'asc' } },
    },
  });
  if (!flag) notFound();

  const [triggerObs, triggerMeds] = await Promise.all([
    prisma.observation.findMany({ where: { id: { in: flag.triggeringEventIds } } }),
    prisma.medicationStatement.findMany({ where: { id: { in: flag.triggeringEventIds } } }),
  ]);

  async function updateStatus(formData: FormData) {
    'use server';
    const user = await requireAuth('CLINICIAN');
    const nextStatus = String(formData.get('status')) as 'ACKNOWLEDGED' | 'DISMISSED' | 'OPEN';
    const reason = String(formData.get('reason') ?? '').trim() || null;
    await prisma.clinicalFlag.update({
      where: { id },
      data: { status: nextStatus, reviewedById: user.id, reviewedAt: new Date(), reviewReason: reason },
    });
    await audit(user.id, `flag.${nextStatus.toLowerCase()}`, `flag:${id}`, { reason, ruleId: flag!.ruleId });
    revalidatePath(`/flags/${id}`);
    revalidatePath('/worklist');
    redirect(`/flags/${id}`);
  }

  async function addComment(formData: FormData) {
    'use server';
    const user = await requireAuth('CLINICIAN');
    const body = String(formData.get('body') ?? '').trim();
    if (!body) return;
    await prisma.flagComment.create({ data: { flagId: id, authorId: user.id, body } });
    await audit(user.id, 'flag.comment', `flag:${id}`, { length: body.length });
    revalidatePath(`/flags/${id}`);
  }

  async function generateExplanation() {
    'use server';
    const user = await requireAuth('CLINICIAN');
    ensureClinicalPromptsRegistered();
    let explanation = `${flag!.promptForReview} Triggered by deterministic rule ${flag!.ruleId} (v${flag!.ruleVersion}) based on structured timeline values (${JSON.stringify(flag!.computedValues)}). Guideline reference: ${flag!.citationText}`;
    let model = 'deterministic-template';
    let promptVer = '1.0.0';
    try {
      const p = await resolvePrompt('clinical.flag_explanation');
      promptVer = p.version;
      const res = await writeText(
        p.text,
        `Rule: ${flag!.ruleId} (${flag!.ruleName}, v${flag!.ruleVersion})\nSeverity: ${flag!.severity}\nPrompt: ${flag!.promptForReview}\nComputed values: ${JSON.stringify(flag!.computedValues)}\nGuideline citation: ${flag!.citationText}`,
        { agent: 'flag-explanation', promptKey: 'clinical.flag_explanation', promptVersion: p.version, inputRef: `flag:${id}` },
      );
      explanation = res.text;
      model = res.model;
    } catch {
      // Keep deterministic explanation if LLM gateway is unavailable
    }
    await prisma.clinicalFlag.update({
      where: { id },
      data: { explanation, explanationModel: model, explanationPromptVer: promptVer },
    });
    await audit(user.id, 'flag.explanation_generated', `flag:${id}`, { model, promptVer });
    revalidatePath(`/flags/${id}`);
  }

  const computed = (flag.computedValues ?? {}) as Record<string, unknown>;

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[
          { label: 'Worklist', href: '/worklist' },
          { label: flag.patient.syntheticId, href: `/patients/${flag.patientId}` },
          { label: `${flag.ruleId} Flag` },
        ]}
        title={flag.title}
        subtitle={`Synthetic patient ${flag.patient.givenName} ${flag.patient.familyName} (${flag.patient.syntheticId}) · Evaluated ${flag.evaluatedAt.toISOString().slice(0, 10)}`}
      >
        <SeverityBadge severity={flag.severity} />
        <Badge cls="bg-muted text-muted-foreground">{flag.status}</Badge>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <SectionPanel icon={Scale} title="Deterministic Rule Evidence" text={`Rule ${flag.ruleId} · Version ${flag.ruleVersion} · Status: draft, requires clinical validation`}>
            <p className="mb-4 text-sm font-medium">{flag.promptForReview}</p>

            <div className="mb-4 grid gap-2 sm:grid-cols-2">
              {Object.entries(computed).map(([k, v]) => (
                <div key={k} className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
                  <div className="label">{k}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold">{String(v ?? '—')}</div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="label">Triggering Timeline Records</div>
              {triggerObs.map((o) => (
                <div key={o.id} className="flex items-center justify-between rounded border border-border px-3 py-1.5 text-xs">
                  <span><strong>{o.code}</strong> = <span className="font-mono">{o.valueNum} {o.unit}</span></span>
                  <span className="font-mono text-muted-foreground">{o.observedAt.toISOString().slice(0, 10)} · {o.id}</span>
                </div>
              ))}
              {triggerMeds.map((m) => (
                <div key={m.id} className="flex items-center justify-between rounded border border-border px-3 py-1.5 text-xs">
                  <span><strong className="capitalize">{m.drugName}</strong> ({m.drugClass}) {m.dose} {m.doseUnit} · {m.status}</span>
                  <span className="font-mono text-muted-foreground">started {m.startDate.toISOString().slice(0, 10)}</span>
                </div>
              ))}
            </div>
          </SectionPanel>

          <SectionPanel icon={BookOpen} title="Guideline Citation & Plain-Language Explanation">
            <div className="mb-4 rounded-lg border border-border bg-muted/30 p-3 text-xs">
              <div className="font-semibold text-foreground">{flag.citationKey}</div>
              <p className="mt-1 text-muted-foreground">{flag.citationText}</p>
            </div>
            {flag.explanation ? (
              <div className="space-y-2">
                <p className="text-sm leading-relaxed">{flag.explanation}</p>
                <div className="text-[11px] text-muted-foreground">
                  Generated by <span className="font-mono">{flag.explanationModel}</span> (prompt {flag.explanationPromptVer})
                </div>
              </div>
            ) : (
              <form action={generateExplanation}>
                <button type="submit" className="btn">
                  <Sparkles className="h-4 w-4" />
                  Generate Plain-Language Explanation
                </button>
              </form>
            )}
          </SectionPanel>

          <SectionPanel icon={MessageSquare} title="Clinician Discussion & Audit Notes">
            <div className="mb-4 space-y-2">
              {flag.comments.length === 0 ? (
                <p className="text-xs text-muted-foreground">No comments yet.</p>
              ) : (
                flag.comments.map((c) => (
                  <div key={c.id} className="rounded-lg border border-border bg-muted/25 p-3 text-sm">
                    <div className="mb-1 text-xs text-muted-foreground">
                      <strong>{c.author?.name ?? c.author?.email ?? 'Clinician'}</strong> · {c.createdAt.toISOString().slice(0, 16).replace('T', ' ')}
                    </div>
                    <p>{c.body}</p>
                  </div>
                ))
              )}
            </div>
            <form action={addComment} className="space-y-2">
              <textarea name="body" rows={2} required className="input" placeholder="Add a clinical review note (logged to audit trail)..." />
              <button type="submit" className="btn btn-primary text-xs">Add Comment</button>
            </form>
          </SectionPanel>
        </div>

        {/* Human-in-the-loop review actions */}
        <div className="space-y-4">
          <div className="panel p-5 space-y-4">
            <h2 className="font-semibold">Clinician Review Action</h2>
            <p className="text-xs text-muted-foreground">
              Every acknowledge or dismiss action is recorded in the append-only audit log (Principle 4).
            </p>
            {flag.reviewedAt && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                <div>Status: <strong>{flag.status}</strong></div>
                <div>By: {flag.reviewedBy?.name ?? flag.reviewedBy?.email ?? 'Clinician'}</div>
                <div>At: {flag.reviewedAt.toISOString().slice(0, 16).replace('T', ' ')}</div>
                {flag.reviewReason && <div className="mt-1 italic">&ldquo;{flag.reviewReason}&rdquo;</div>}
              </div>
            )}

            <form action={updateStatus} className="space-y-2">
              <input type="hidden" name="status" value="ACKNOWLEDGED" />
              <input type="text" name="reason" className="input text-xs" placeholder="Optional note (e.g. will discuss at next visit)" />
              <button type="submit" className="btn btn-primary w-full">
                <CheckCircle2 className="h-4 w-4" />
                Acknowledge Flag
              </button>
            </form>

            <form action={updateStatus} className="space-y-2 border-t border-border pt-3">
              <input type="hidden" name="status" value="DISMISSED" />
              <input type="text" name="reason" required className="input text-xs" placeholder="Reason for dismissal (required)" />
              <button type="submit" className="btn w-full">
                <XCircle className="h-4 w-4" />
                Dismiss with Reason
              </button>
            </form>

            <div className="border-t border-border pt-3">
              <Link href={`/patients/${flag.patientId}`} className="btn btn-ghost w-full text-xs">
                View Full Patient Timeline
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
