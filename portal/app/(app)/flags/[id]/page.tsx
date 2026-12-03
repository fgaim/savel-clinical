import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Check, BellOff, XCircle, RotateCcw, Sparkles, Scale, Database, History, BookOpen, Calculator } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { PageHeader, SeverityBadge, FlagStatusBadge, ValidationBadge, SectionPanel, Badge, crumbText } from '@/components/ui';
import { When, Ago } from '@/components/when';
import { Toast } from '@/components/toast';
import { Markdown } from '@/components/markdown';
import { SubmitButton } from '@/components/submit-button';
import { Discussion, People } from '@/components/discussion';
import { AskAssistant } from '@/components/chat/ask-assistant';
import { AutoRefresh } from '@/components/auto-refresh';
import { PatientTimeline, type TimelineData } from '@/components/clinical/patient-timeline';
import { reviewFlag, requestExplanation } from '@/clinical/actions';
import { activeRuleset } from '@/clinical/rules/active';
import { guidelinePassage } from '@/clinical/explain';
import { ageOn, drugLabel, RULE_SHORT } from '@/clinical/format';
import { safetyValue } from '@/clinical/safety';
import { codeLabel } from '@/clinical/sources';
import { reviewReasonText } from '@/clinical/dismissal';
import { DismissReasons } from '@/components/clinical/dismiss-reasons';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const f = await prisma.clinicalFlag.findUnique({ where: { id }, select: { title: true } });
  return { title: f?.title ?? 'Flag' };
}

const SAVED: Record<string, string> = { acknowledge: 'Acknowledged. It stays on the patient until the condition clears.', snooze: 'Snoozed. It returns when the snooze ends, or sooner if its data changes.', dismiss: 'Dismissed with your reason. It reopens only if its data changes.', reopen: 'Reopened.' };
const ERR: Record<string, string> = { reason: 'Give a reason to dismiss a flag.', reasonCode: 'Choose a reason to dismiss this flag.', reasonNote: 'Add a short note when the reason is “Other”.', role: 'Only clinicians can dismiss a flag.', assignee: 'That person is not available.', notYours: 'You can only delete your own comments.' };

const label = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').toLowerCase();

export default async function FlagPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string; explaining?: string }> }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireAuth('NURSE')]);
  const f = await prisma.clinicalFlag.findUnique({
    where: { id },
    include: {
      reviewedBy: { select: { name: true, title: true } },
      comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, name: true, email: true, image: true } } } },
      assignees: { include: { user: { select: { id: true, name: true, email: true, image: true, title: true, role: true } } } },
      patient: {
        include: {
          observations: { where: { status: 'final', code: { in: ['DAS28-CRP', 'CDAI', 'CRP', 'HAQ-DI'] } }, orderBy: { observedAt: 'asc' } },
          medications: { orderBy: { startDate: 'asc' } },
          encounters: { where: { status: 'final' }, select: { id: true, occurredAt: true, encounterType: true } },
          flags: { where: { status: { not: 'RESOLVED' }, severity: { not: 'INFO' } }, select: { id: true, ruleId: true, severity: true, title: true, onsetAt: true, openedAt: true } },
        },
      },
    },
  });
  if (!f) notFound();
  const [trigObs, trigMeds, team, audit, active, history] = await Promise.all([
    prisma.observation.findMany({ where: { id: { in: f.triggeringEventIds } }, orderBy: { observedAt: 'asc' } }),
    prisma.medicationStatement.findMany({ where: { id: { in: f.triggeringEventIds } } }),
    prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['NURSE', 'CLINICIAN', 'CLINICAL_LEAD'] } }, select: { id: true, name: true, email: true, image: true, title: true, role: true }, orderBy: { name: 'asc' } }),
    prisma.auditLog.findMany({ where: { target: `flag:${f.id}` }, orderBy: { at: 'desc' }, take: 20, include: { actor: { select: { name: true } } } }),
    activeRuleset(),
    prisma.auditLog.count({ where: { action: 'flag.dismiss', payload: { path: ['patientId'], equals: f.patientId } } }),
  ]);
  const rule = active.config.rules.find((r) => r.id === f.ruleId);
  const passage = await guidelinePassage(f.citationKey, `${f.ruleName} ${f.citationText}`).catch(() => null);
  const values = Object.entries(f.computedValues as Record<string, unknown>);
  const p = f.patient;
  const timeline: TimelineData = {
    das: p.observations.filter((o) => o.code === 'DAS28-CRP').map((o) => ({ t: o.observedAt.toISOString(), v: o.valueNum!, id: o.id })),
    cdai: p.observations.filter((o) => o.code === 'CDAI').map((o) => ({ t: o.observedAt.toISOString(), v: o.valueNum!, id: o.id })),
    crp: p.observations.filter((o) => o.code === 'CRP').map((o) => ({ t: o.observedAt.toISOString(), v: o.valueNum!, id: o.id })),
    haq: [],
    meds: p.medications.map((m) => ({ id: m.id, drug: drugLabel(m.drugName), cls: m.drugClass, label: `${drugLabel(m.drugName)} ${m.dose} ${m.doseUnit} ${m.frequency}`, start: m.startDate.toISOString(), end: m.endDate?.toISOString() ?? null, reduced: !m.isFullDose })),
    flags: p.flags.map((x) => ({ id: x.id, ruleId: x.ruleId, severity: x.severity, title: x.title, onset: (x.onsetAt ?? x.openedAt).toISOString() })),
    visits: p.encounters.map((e) => ({ id: e.id, t: e.occurredAt.toISOString(), kind: e.encounterType })),
    reported: [],
    today: new Date().toISOString(),
  };
  const clinician = hasRole(user.role, 'CLINICIAN');
  // Monitoring, documentation and vaccination work: a specialist nurse is suggested first.
  const monitoring = ['R6', 'R8', 'R9', 'R11'].includes(f.ruleId);
  return (
    <>
      {sp.saved && <Toast>{SAVED[sp.saved] ?? 'Saved.'}</Toast>}
      {sp.error && <Toast variant="error">{ERR[sp.error] ?? sp.error}</Toast>}
      {sp.explaining && !f.explanation && <AutoRefresh everyMs={4000} forMs={120_000} />}
      <PageHeader
        crumbs={[{ label: 'Worklist', href: '/worklist' }, { label: `${p.givenName} ${p.familyName}`, href: `/patients/${p.id}` }, { label: crumbText(f.title, 40) }]}
        title={f.title}
        subtitle={<span className="flex flex-wrap items-center gap-2"><SeverityBadge severity={f.severity} /><FlagStatusBadge status={f.status} /><span className="text-muted-foreground">{f.ruleId} · {RULE_SHORT[f.ruleId]} · <Link className="hover:text-foreground" href={`/patients/${p.id}`}>{p.givenName} {p.familyName}, {ageOn(p.birthDate)} y ({p.id})</Link></span></span>}
      >
        <AskAssistant kind="flag" id={f.id} label={`${f.ruleId} ${f.title} (${p.id})`} />
      </PageHeader>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <section className="panel p-5">
            <h2 className="label">Prompt for review</h2>
            <p className="mt-2 text-lg leading-snug">{f.promptForReview}</p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
              <span>Condition holds since <span className="font-medium text-foreground"><When date={f.onsetAt} /></span></span>
              <span>Flag opened <Ago date={f.openedAt} /></span>
              <span>Last evaluated <Ago date={f.evaluatedAt} /></span>
            </div>
            {f.status !== 'OPEN' && f.reviewedBy && (
              <p className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-sm">{f.status === 'DISMISSED' ? 'Dismissed' : f.status === 'SNOOZED' ? 'Snoozed' : 'Acknowledged'} by {f.reviewedBy.name}{f.reviewedBy.title ? ` (${f.reviewedBy.title})` : ''} <Ago date={f.reviewedAt} />{f.reviewReasonCode ? <>: <span className="font-medium">{reviewReasonText(f.reviewReasonCode, null)}</span>{f.reviewReason ? <> · <span className="italic">“{f.reviewReason}”</span></> : ''}</> : f.reviewReason ? <>: <span className="italic">“{f.reviewReason}”</span></> : ''}{f.snoozedUntil ? <> · until <When date={f.snoozedUntil} /></> : ''}</p>
            )}

            <div id="review" className="mt-5 flex scroll-mt-24 flex-wrap items-end gap-2 border-t border-border pt-4">
              {f.status !== 'ACKNOWLEDGED' && (
                <form action={reviewFlag}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="action" value="acknowledge" /><SubmitButton className="btn btn-primary" pendingText="Saving…"><Check className="h-4 w-4" />Acknowledge</SubmitButton></form>
              )}
              {f.status !== 'SNOOZED' && (
                <form action={reviewFlag} className="flex items-center gap-1"><input type="hidden" name="id" value={f.id} /><input type="hidden" name="action" value="snooze" />
                  <select name="days" defaultValue="30" className="input h-9 w-auto py-1" aria-label="Snooze for"><option value="14">2 weeks</option><option value="30">1 month</option><option value="90">3 months</option></select>
                  <SubmitButton className="btn" pendingText="Saving…"><BellOff className="h-4 w-4" />Snooze</SubmitButton>
                </form>
              )}
              {clinician && f.status !== 'DISMISSED' && (
                <details key={sp.error ?? 'closed'} className="group" open={sp.error === 'reasonCode' || sp.error === 'reasonNote' || undefined}>
                  <summary className="btn cursor-pointer list-none"><XCircle className="h-4 w-4" />Dismiss…</summary>
                  <form action={reviewFlag} className="mt-2 w-full max-w-2xl space-y-3 rounded-lg border border-border p-3"><input type="hidden" name="id" value={f.id} /><input type="hidden" name="action" value="dismiss" />
                    <DismissReasons />
                    <div className="flex items-center gap-3">
                      <SubmitButton className="btn btn-danger" pendingText="Saving…">Dismiss</SubmitButton>
                      <span className="text-xs text-muted-foreground">It reopens if its data changes. Reasons feed the per-rule override rate on the Evaluation page.</span>
                    </div>
                  </form>
                </details>
              )}
              {f.status !== 'OPEN' && f.status !== 'RESOLVED' && (
                <form action={reviewFlag}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="action" value="reopen" /><SubmitButton className="btn btn-ghost" pendingText="Saving…"><RotateCcw className="h-4 w-4" />Reopen</SubmitButton></form>
              )}
              <span className="ml-auto text-xs text-muted-foreground">Every action is recorded with the rule version that produced this flag.</span>
            </div>
          </section>

          <section className="panel p-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold"><Sparkles className="h-4 w-4 text-primary" />In plain language</h2>
              {f.explanation && <span className="text-[11px] text-muted-foreground">{f.explanationModel} · prompt {f.explanationPromptVer}</span>}
            </div>
            {f.explanation ? (
              <div className="text-[15px]"><Markdown>{f.explanation}</Markdown></div>
            ) : sp.explaining ? (
              <p className="animate-pulse text-sm text-muted-foreground">Writing an explanation from the flag record and its guideline…</p>
            ) : (
              <form action={requestExplanation} className="flex flex-wrap items-center gap-3"><input type="hidden" name="id" value={f.id} /><p className="flex-1 text-sm text-muted-foreground">An explanation is written from this flag’s record and citation. It explains; it never recomputes the flag.</p><SubmitButton className="btn" pendingText="Starting…"><Sparkles className="h-4 w-4" />Explain</SubmitButton></form>
            )}
          </section>

          <section className="panel p-5">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><Database className="h-4 w-4 text-primary" />The data behind it</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <h3 className="label mb-2 flex items-center gap-1.5"><Calculator className="h-3.5 w-3.5" />Computed by the rule</h3>
                <dl className="divide-y divide-border rounded-lg border border-border text-sm">
                  {values.map(([k, v]) => <div key={k} className="flex justify-between gap-3 px-3 py-1.5"><dt className="text-muted-foreground">{label(k)}</dt><dd className="text-right font-medium tabular-nums">{typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 10) : String(v)}</dd></div>)}
                </dl>
              </div>
              <div>
                <h3 className="label mb-2">Triggering data points</h3>
                <ul className="space-y-1.5 text-sm">
                  {trigMeds.map((m) => <li key={m.id}><Link className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-1.5 hover:border-primary/40" href={`/patients/${p.id}#e-${m.id}`}><span><span className="font-medium">{drugLabel(m.drugName)}</span> {m.dose} {m.doseUnit} {m.frequency}</span><span className="text-xs text-muted-foreground">from {m.startDate.toISOString().slice(0, 10)}</span></Link></li>)}
                  {trigObs.map((o) => <li key={o.id}><Link className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-1.5 hover:border-primary/40" href={`/patients/${p.id}#e-${o.id}`}><span>{codeLabel(o.code)} <span className="font-semibold tabular-nums">{o.valueNum ?? safetyValue(o.code, o.valueText)}</span></span><span className="text-xs text-muted-foreground">{o.observedAt.toISOString().slice(0, 10)}</span></Link></li>)}
                  {!trigObs.length && !trigMeds.length && <li className="text-muted-foreground">The absence of data triggered this flag (no recent measurement).</li>}
                </ul>
              </div>
            </div>
            <div className="mt-5"><PatientTimeline data={timeline} initialYears={2} /></div>
          </section>

          <Discussion flagId={f.id} comments={f.comments} team={team} me={user.id} isAdmin={user.role === 'ADMIN'} />
        </div>

        <aside className="space-y-6">
          <SectionPanel icon={Scale} title={`Rule ${f.ruleId} · ${f.ruleName}`} text={rule?.description}>
            <div className="-mt-1 mb-3 flex flex-wrap items-center gap-1.5"><Badge cls="bg-muted text-foreground">version {f.ruleVersion}</Badge><ValidationBadge validated={f.ruleValidationStatus === 'clinically_approved'} /></div>
            {rule && (
              <dl className="space-y-1 text-xs">
                {Object.entries({ ...(rule.windows ?? {}), ...(rule.thresholds ?? {}) }).flatMap(([k, v]) => (v && typeof v === 'object' ? Object.entries(v as Record<string, unknown>).map(([a, b]) => [`${k} ${a}`, b] as const) : [[k, v] as const])).map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{label(k)}</dt><dd className="font-mono">{String(v)}</dd></div>)}
              </dl>
            )}
            <Link href={`/rules#${f.ruleId}`} className="mt-3 inline-block text-xs text-primary hover:underline">All rules and versions</Link>
          </SectionPanel>

          <SectionPanel icon={BookOpen} title="Guideline" text={f.citationKey}>
            <p className="-mt-1 text-sm">{f.citationText}</p>
            {passage ? (
              <blockquote className="mt-3 border-l-2 border-primary/40 pl-3 text-xs text-muted-foreground">
                “{passage.text.slice(0, 420)}{passage.text.length > 420 ? '…' : ''}”
                <Link className="mt-1 block text-primary hover:underline" href={`/knowledge/${passage.documentId}#p-${passage.chunkId}`}>{passage.title}</Link>
              </blockquote>
            ) : <p className="mt-2 text-xs text-muted-foreground">The cited source is not in the knowledge base yet.</p>}
          </SectionPanel>

          <People flagId={f.id} prefer={monitoring ? 'NURSE' : 'CLINICIAN'} assignees={f.assignees} team={team} me={user.id} />

          <section className="panel p-4">
            <h2 className="mb-2 flex items-center gap-2 font-semibold"><History className="h-4 w-4 text-primary" />Audit trail</h2>
            <ul className="space-y-1.5 text-xs">
              {audit.map((a) => <li key={a.id} className="flex justify-between gap-2"><span><span className="font-medium">{a.action.replace('flag.', '')}</span> · {a.actor?.name ?? 'rules engine'}</span><span className="text-muted-foreground"><Ago date={a.at} /></span></li>)}
              <li className="flex justify-between gap-2 text-muted-foreground"><span>opened by rules {f.ruleVersion}</span><Ago date={f.openedAt} /></li>
            </ul>
            {history > 0 && <p className="mt-2 text-xs text-muted-foreground">{history} earlier dismissal{history === 1 ? '' : 's'} for this patient.</p>}
          </section>
        </aside>
      </div>
    </>
  );
}
