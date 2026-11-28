import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  FileText, RefreshCw, Activity, Pill, FlaskConical, TriangleAlert, CalendarClock, ArrowUpRight, ArrowDownRight, ArrowRight, NotebookText, ClipboardList, Stethoscope, Phone, UserRound, Sparkles, Quote,
} from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { getSetting } from '@/lib/settings';
import { PageHeader, Badge, SeverityBadge, FlagStatusBadge, ActivityBadge, DrugClassBadge, ExperimentalBadge, SectionPanel } from '@/components/ui';
import { When } from '@/components/when';
import { Toast } from '@/components/toast';
import { SubmitButton } from '@/components/submit-button';
import { AskAssistant } from '@/components/chat/ask-assistant';
import { PatientTimeline, type TimelineData } from '@/components/clinical/patient-timeline';
import { NoteText } from '@/components/clinical/note-text';
import { requestSummary, reevaluatePatient, extractPatientNotes, reviewQuestionnaire } from '@/clinical/actions';
import { ageOn, cdaiCategory, dasCategory, drugLabel, daysAgo, LAB_LABEL, RULE_SHORT, trend } from '@/clinical/format';
import { codeLabel } from '@/clinical/sources';
import { RISK_DISCLAIMER } from '@/clinical/risk/model';
import { BASELINE_MODEL } from '@/clinical/extraction/run';
import { questionnaireLabel } from '@/clinical/portal/labels';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: id };
}

const ENC_ICON: Record<string, typeof Stethoscope> = { outpatient_rheumatology: Stethoscope, nurse_followup: UserRound, telephone: Phone };
const ENC_LABEL: Record<string, string> = { outpatient_rheumatology: 'Rheumatologist visit', nurse_followup: 'Nurse visit', telephone: 'Telephone review' };

export default async function PatientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ rules?: string; extracting?: string }> }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireAuth('NURSE')]);
  const p = await prisma.patient.findFirst({
    where: { OR: [{ id }, { syntheticId: id.toUpperCase() }] },
    include: {
      primaryClinician: { select: { name: true, title: true } },
      encounters: { orderBy: { occurredAt: 'desc' } },
      observations: { orderBy: { observedAt: 'asc' } },
      medications: { orderBy: { startDate: 'asc' } },
      notes: { orderBy: { authoredAt: 'desc' }, include: { extractedFacts: true } },
      flags: { where: { status: { not: 'RESOLVED' } }, orderBy: [{ severity: 'desc' }, { openedAt: 'desc' }] },
      appointments: { where: { startsAt: { gte: new Date(Date.now() - 86_400_000) } }, orderBy: { startsAt: 'asc' }, take: 3, include: { clinician: { select: { name: true } } } },
      questionnaires: { orderBy: { submittedAt: 'desc' } },
      riskPredictions: { orderBy: { computedAt: 'desc' }, take: 1 },
      preVisitSummaries: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, createdAt: true } },
    },
  });
  if (!p) notFound();
  const showRisk = hasRole(user.role, 'CLINICIAN') && (await getSetting<boolean>('features.risk'));
  const obs = (code: string) => p.observations.filter((o) => o.code === code);
  const das = obs('DAS28-CRP');
  const cdai = obs('CDAI');
  const haq = obs('HAQ-DI');
  const lastDas = das.at(-1), prevDas = das.at(-2);
  const t = trend(lastDas?.valueNum, prevDas?.valueNum);
  const current = p.medications.filter((m) => !m.endDate && m.status !== 'stopped');
  const labCodes = ['HB', 'CBC', 'PLT', 'ALT', 'CREATININE'];
  const lastLabs = labCodes.map((c) => obs(c).at(-1)).filter((x) => !!x);
  const lastLabDate = lastLabs.reduce<Date | null>((d, l) => (!d || l!.observedAt > d ? l!.observedAt : d), null);
  const openFlags = p.flags.filter((f) => f.severity !== 'INFO');
  const r1 = p.flags.find((f) => f.ruleId === 'R1');
  const risk = p.riskPredictions[0];
  const contributors = (risk?.topContributors ?? []) as { feature: string; value: number; contribution: number }[];
  const unreviewed = p.questionnaires.filter((q) => !q.reviewedAt);
  const facts = (noteId: string) => {
    const n = p.notes.find((x) => x.id === noteId)!;
    const llm = n.extractedFacts.filter((f) => f.extractorModel !== BASELINE_MODEL);
    return llm.length ? llm : n.extractedFacts;
  };
  const conflicts = p.notes.flatMap((n) => facts(n.id).filter((f) => f.conflictStatus === 'CONFLICT').map((f) => ({ ...f, note: n })));
  const obsByEnc = new Map<string, typeof p.observations>();
  for (const o of p.observations) if (o.encounterId) obsByEnc.set(o.encounterId, [...(obsByEnc.get(o.encounterId) ?? []), o]);
  const today = new Date().toISOString();
  const timeline: TimelineData = {
    das: das.map((o) => ({ t: o.observedAt.toISOString(), v: o.valueNum!, id: o.id })),
    cdai: cdai.map((o) => ({ t: o.observedAt.toISOString(), v: o.valueNum!, id: o.id })),
    crp: obs('CRP').map((o) => ({ t: o.observedAt.toISOString(), v: o.valueNum!, id: o.id })),
    haq: haq.map((o) => ({ t: o.observedAt.toISOString(), v: o.valueNum!, id: o.id })),
    meds: p.medications.map((m) => ({ id: m.id, drug: drugLabel(m.drugName), cls: m.drugClass, label: `${drugLabel(m.drugName)} ${m.dose} ${m.doseUnit} ${m.frequency}`, start: m.startDate.toISOString(), end: m.endDate?.toISOString() ?? null, reduced: !m.isFullDose })),
    flags: openFlags.map((f) => ({ id: f.id, ruleId: f.ruleId, severity: f.severity, title: f.title, onset: (f.onsetAt ?? f.openedAt).toISOString() })),
    visits: p.encounters.map((e) => ({ id: e.id, t: e.occurredAt.toISOString(), kind: e.encounterType })),
    reported: p.questionnaires.map((q) => ({ id: q.id, t: q.submittedAt.toISOString(), label: q.kind.replace('_', ' ') })),
    today,
  };
  return (
    <>
      {sp.rules && <Toast>{`Rules re-evaluated: ${sp.rules.split('-')[0]} opened, ${sp.rules.split('-')[1]} resolved.`}</Toast>}
      {sp.extracting && <Toast variant="info">Extracting facts from the notes. Refresh in a minute.</Toast>}
      <PageHeader
        crumbs={[{ label: 'Patients', href: '/patients' }, { label: p.syntheticId }]}
        title={`${p.givenName} ${p.familyName}`}
        subtitle={<span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-mono text-xs">{p.syntheticId}</span>·<span>{p.sex}, {ageOn(p.birthDate)} years</span>·<span>{p.region}</span>·<span>RA since {p.diagnosisDate.getUTCFullYear()} ({ageOn(p.diagnosisDate)} y)</span>{p.primaryClinician && <>·<span>{p.primaryClinician.name}</span></>}</span>}
      >
        <form action={requestSummary}><input type="hidden" name="patientId" value={p.id} /><SubmitButton className="btn btn-primary" pendingText="Preparing…"><FileText className="h-4 w-4" />Pre-visit brief</SubmitButton></form>
        <AskAssistant kind="patient" id={p.id} label={`${p.syntheticId} ${p.givenName} ${p.familyName}`} />
        <form action={reevaluatePatient}><input type="hidden" name="patientId" value={p.id} /><SubmitButton className="btn" pendingText="Evaluating…" title="Run the active rule set for this patient now"><RefreshCw className="h-4 w-4" />Re-run rules</SubmitButton></form>
      </PageHeader>

      <div className="mb-4 flex flex-wrap gap-1.5">
        <Badge cls={p.rfPositive ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'bg-muted text-muted-foreground'}>RF {p.rfPositive ? 'positive' : 'negative'}</Badge>
        <Badge cls={p.acpaPositive ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'bg-muted text-muted-foreground'}>ACPA {p.acpaPositive ? 'positive' : 'negative'}</Badge>
        {p.smoker && <Badge cls="bg-amber-500/10 text-amber-800 dark:text-amber-300">Smoker</Badge>}
        {p.comorbidities.map((c) => <Badge key={c} cls="bg-muted text-muted-foreground">{c.replace(/_/g, ' ')}</Badge>)}
        {p.appointments[0] && <Badge cls="bg-sky-500/10 text-sky-700 dark:text-sky-300"><CalendarClock className="mr-1 h-3 w-3" />Next: <When date={p.appointments[0].startsAt} time /> · {p.appointments[0].kind}</Badge>}
      </div>

      {/* Key figures */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="panel p-4">
          <div className="label">Disease activity</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-semibold tabular-nums">{lastDas?.valueNum?.toFixed(2) ?? '—'}</span>
            {t === 'up' && <ArrowUpRight className="h-5 w-5 text-red-600" aria-label="rising" />}{t === 'down' && <ArrowDownRight className="h-5 w-5 text-emerald-600" aria-label="falling" />}{t === 'flat' && <ArrowRight className="h-5 w-5 text-muted-foreground" aria-label="stable" />}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"><ActivityBadge category={dasCategory(lastDas?.valueNum)} />DAS28-CRP · <When date={lastDas?.observedAt ?? null} /></div>
        </div>
        <div className="panel p-4">
          <div className="label">CDAI</div>
          <div className="mt-2 text-3xl font-semibold tabular-nums">{cdai.at(-1)?.valueNum?.toFixed(1) ?? '—'}</div>
          <div className="mt-1 text-xs text-muted-foreground"><ActivityBadge category={cdaiCategory(cdai.at(-1)?.valueNum)} /></div>
        </div>
        <div className="panel p-4">
          <div className="label">Function (HAQ-DI)</div>
          <div className="mt-2 text-3xl font-semibold tabular-nums">{haq.at(-1)?.valueNum?.toFixed(2) ?? '—'}</div>
          <div className="mt-1 text-xs text-muted-foreground">0 none – 3 severe{haq.at(-1)?.provenance === 'patient_reported' ? ' · patient-reported' : ''}</div>
        </div>
        <div className="panel p-4">
          <div className="label">Safety labs</div>
          <div className="mt-2 text-3xl font-semibold tabular-nums">{daysAgo(lastLabDate) ?? '—'}<span className="text-base font-normal text-muted-foreground"> days</span></div>
          <div className="mt-1 text-xs text-muted-foreground">since last draw{p.flags.some((f) => f.ruleId === 'R6' && f.status === 'OPEN') ? <span className="text-red-600"> · overdue</span> : ''}</div>
        </div>
        <div className="panel col-span-2 p-4 lg:col-span-1">
          <div className="label">Open flags</div>
          <div className="mt-2 flex items-baseline gap-2"><span className="text-3xl font-semibold tabular-nums">{openFlags.filter((f) => f.status === 'OPEN').length}</span><span className="text-xs text-muted-foreground">{openFlags.filter((f) => f.severity === 'RED' && f.status === 'OPEN').length} red</span></div>
          <div className="mt-1 text-xs text-muted-foreground">{unreviewed.length ? <span className="text-sky-700 dark:text-sky-300">{unreviewed.length} patient-reported to review</span> : 'no patient-reported data waiting'}</div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <section className="panel p-4 sm:p-5">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div><h2 className="flex items-center gap-2 font-semibold"><Activity className="h-4 w-4 text-primary" />Timeline</h2><p className="text-sm text-muted-foreground">{p.encounters.length} visits since {p.diagnosisDate.getUTCFullYear()}, {p.medications.length} regimens, {p.observations.length} measurements.</p></div>
              {r1 && <Link href={`/flags/${r1.id}`} className="shrink-0"><ActivityBadge category={(r1.computedValues as { category?: string }).category} /></Link>}
            </div>
            <PatientTimeline data={timeline} />
          </section>

          <section className="panel p-4 sm:p-5">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><Pill className="h-4 w-4 text-primary" />Medication history</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">Regimen</th><th className="py-2 pr-3 font-medium">Class</th><th className="py-2 pr-3 font-medium">From</th><th className="py-2 pr-3 font-medium">To</th><th className="py-2 font-medium">Reason</th></tr></thead>
                <tbody>
                  {[...p.medications].reverse().map((m) => (
                    <tr key={m.id} id={`e-${m.id}`} className="scroll-mt-24 border-b border-border/60 last:border-0 target:bg-primary/10">
                      <td className="py-2 pr-3"><span className="font-medium">{drugLabel(m.drugName)}</span> {m.dose} {m.doseUnit} {m.frequency}{!m.isFullDose && <Badge cls="ml-1.5 bg-violet-500/10 text-violet-700 dark:text-violet-300">reduced</Badge>}{m.taperingReviewAt && <Badge cls="ml-1.5 bg-muted text-muted-foreground">taper reviewed {m.taperingReviewAt.toISOString().slice(0, 10)}</Badge>}</td>
                      <td className="py-2 pr-3"><DrugClassBadge drugClass={m.drugClass} /></td>
                      <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{m.startDate.toISOString().slice(0, 10)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{m.endDate ? m.endDate.toISOString().slice(0, 10) : <span className="font-medium text-emerald-700 dark:text-emerald-400">ongoing</span>}</td>
                      <td className="py-2 text-xs text-muted-foreground">{m.changeReason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><NotebookText className="h-4 w-4 text-primary" />Visits and notes</h2>
            {conflicts.length > 0 && (
              <div className="mb-3 rounded-lg border border-red-500/25 bg-red-500/5 p-3 text-sm">
                <div className="flex items-center gap-2 font-medium text-red-700 dark:text-red-300"><Quote className="h-4 w-4" />{conflicts.length} note{conflicts.length === 1 ? '' : 's'} disagree with the structured record</div>
                <ul className="mt-1.5 space-y-1 text-xs text-muted-foreground">{conflicts.slice(0, 4).map((c) => <li key={c.id}><a className="hover:text-foreground" href={`#e-${c.noteId}`}>{c.note.authoredAt.toISOString().slice(0, 10)}: {c.conflictDetail}</a></li>)}</ul>
                <p className="mt-1.5 text-xs text-muted-foreground">Both values are kept; the structured record is never overwritten.</p>
              </div>
            )}
            <ol className="space-y-3">
              {p.encounters.map((e) => {
                const Icon = ENC_ICON[e.encounterType] ?? Stethoscope;
                const note = p.notes.find((n) => n.encounterId === e.id);
                const eo = obsByEnc.get(e.id) ?? [];
                const val = (c: string) => eo.find((o) => o.code === c);
                return (
                  <li key={e.id} id={`e-${e.id}`} className="panel scroll-mt-24 p-4 target:ring-2 target:ring-primary">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <Icon className="h-4 w-4 text-muted-foreground" /><span className="font-medium">{ENC_LABEL[e.encounterType] ?? e.encounterType}</span>
                      <span className="text-muted-foreground">· <When date={e.occurredAt} /> · {e.clinicianName}</span>
                      {val('DAS28-CRP') && <span className="ml-auto"><ActivityBadge category={dasCategory(val('DAS28-CRP')!.valueNum)} value={val('DAS28-CRP')!.valueNum} /></span>}
                    </div>
                    {eo.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {eo.map((o) => <span key={o.id} id={`e-${o.id}`} className="chip scroll-mt-24 target:bg-primary/15 target:text-primary">{codeLabel(o.code)} <span className="font-semibold text-foreground tabular-nums">{o.valueNum}</span>{o.unit && o.unit !== 'score' ? ` ${o.unit}` : ''}</span>)}
                      </div>
                    )}
                    {note && (
                      <div id={`e-${note.id}`} className="mt-3 scroll-mt-24 rounded-lg bg-muted/40 p-3 target:ring-2 target:ring-primary">
                        <div className="mb-1 flex items-center gap-2 text-[11px] text-muted-foreground"><span className="font-medium uppercase">{note.language === 'sv' ? 'Swedish note' : 'Note'}</span>{note.authorName && <span>· {note.authorName}</span>}<span className="ml-auto">{facts(note.id).length} facts · {facts(note.id)[0]?.extractorModel === BASELINE_MODEL ? 'baseline' : facts(note.id)[0]?.extractorModel ?? 'not extracted'}</span></div>
                        <NoteText text={note.rawText} facts={facts(note.id)} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            <form action={extractPatientNotes} className="mt-3"><input type="hidden" name="patientId" value={p.id} /><SubmitButton className="btn btn-ghost text-xs" pendingText="Queued…"><Sparkles className="h-3.5 w-3.5" />Extract facts from these notes with the LLM</SubmitButton></form>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="panel p-4">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><TriangleAlert className="h-4 w-4 text-primary" />Flags</h2>
            {openFlags.length === 0 ? <p className="text-sm text-muted-foreground">No flags. The active rules find nothing to review.</p> : (
              <ul className="space-y-2">
                {openFlags.map((f) => (
                  <li key={f.id}>
                    <Link href={`/flags/${f.id}`} className="block rounded-lg border border-border p-3 transition-colors hover:border-primary/40 hover:bg-muted/30">
                      <div className="flex flex-wrap items-center gap-1.5"><SeverityBadge severity={f.severity} /><span className="text-xs font-medium text-muted-foreground">{f.ruleId} · {RULE_SHORT[f.ruleId]}</span>{f.status !== 'OPEN' && <FlagStatusBadge status={f.status} />}</div>
                      <div className="mt-1.5 text-sm font-medium">{f.title}</div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{f.promptForReview}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {p.preVisitSummaries[0] && <Link href={`/patients/${p.id}/summary`} className="mt-3 flex items-center gap-1.5 text-xs text-primary hover:underline"><FileText className="h-3.5 w-3.5" />Latest pre-visit brief, <When date={p.preVisitSummaries[0].createdAt} /></Link>}
          </section>

          <section className="panel p-4">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><Pill className="h-4 w-4 text-primary" />Current treatment</h2>
            {current.length === 0 ? <p className="text-sm text-muted-foreground">No current medication.</p> : (
              <ul className="space-y-2 text-sm">
                {current.map((m) => <li key={m.id} className="flex items-start justify-between gap-2"><a href={`#e-${m.id}`} className="hover:text-primary"><span className="font-medium">{drugLabel(m.drugName)}</span> {m.dose} {m.doseUnit} {m.frequency}<span className="block text-xs text-muted-foreground">since {m.startDate.toISOString().slice(0, 10)}{!m.isFullDose ? ' · reduced dose' : ''}</span></a><DrugClassBadge drugClass={m.drugClass} /></li>)}
              </ul>
            )}
          </section>

          <section className="panel p-4">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><FlaskConical className="h-4 w-4 text-primary" />Latest safety labs</h2>
            <table className="w-full text-sm">
              <tbody>
                {lastLabs.map((l) => {
                  const hi = l!.refHigh != null && l!.valueNum! > l!.refHigh, lo = l!.refLow != null && l!.valueNum! < l!.refLow;
                  return (
                    <tr key={l!.id} id={`e-${l!.id}`} className="scroll-mt-24 border-b border-border/60 last:border-0 target:bg-primary/10">
                      <td className="py-1.5 pr-2">{LAB_LABEL[l!.code] ?? l!.code}</td>
                      <td className={`py-1.5 pr-2 text-right font-medium tabular-nums ${hi || lo ? 'text-red-600' : ''}`}>{l!.valueNum}{hi ? ' ↑' : lo ? ' ↓' : ''}</td>
                      <td className="py-1.5 pr-2 text-xs text-muted-foreground">{l!.unit}</td>
                      <td className="py-1.5 text-right text-xs text-muted-foreground tabular-nums">{l!.observedAt.toISOString().slice(0, 10)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!lastLabs.length && <p className="text-sm text-muted-foreground">No labs recorded.</p>}
          </section>

          {p.questionnaires.length > 0 && (
            <section className="panel p-4">
              <h2 className="mb-3 flex items-center gap-2 font-semibold"><ClipboardList className="h-4 w-4 text-sky-600" />Patient-reported</h2>
              <ul className="space-y-2 text-sm">
                {p.questionnaires.slice(0, 6).map((q) => (
                  <li key={q.id} id={`e-${q.id}`} className="scroll-mt-24 rounded-lg border border-border p-2.5 target:ring-2 target:ring-primary">
                    <div className="flex items-center justify-between gap-2"><span className="font-medium">{questionnaireLabel(q.kind)}</span><span className="text-xs text-muted-foreground"><When date={q.submittedAt} /></span></div>
                    <div className="mt-1 text-xs text-muted-foreground">{Object.entries(q.scores as Record<string, unknown>).filter(([k]) => k !== 'band').map(([k, v]) => `${k.replace('_', ' ')} ${String(v)}`).join(' · ')}</div>
                    {q.note && <p className="mt-1 text-xs italic">“{q.note}”</p>}
                    {!q.reviewedAt ? <form action={reviewQuestionnaire} className="mt-1.5"><input type="hidden" name="id" value={q.id} /><button className="text-xs font-medium text-primary hover:underline">Mark reviewed</button></form> : <span className="mt-1 block text-[11px] text-muted-foreground">reviewed</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {showRisk && risk && (
            <SectionPanel icon={Sparkles} title="Flare risk if tapered" text="Probability of a flare within 12 months after a dose reduction.">
              <div className="-mt-2 mb-3"><ExperimentalBadge /></div>
              <div className="flex items-baseline gap-2"><span className="text-3xl font-semibold tabular-nums">{Math.round(risk.flareRisk12m * 100)}%</span><Badge cls={risk.riskBand === 'high' ? 'bg-red-500/10 text-red-700 dark:text-red-300' : risk.riskBand === 'moderate' ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}>{risk.riskBand}</Badge></div>
              <div className="mt-3 space-y-1.5">
                {contributors.map((c) => (
                  <div key={c.feature} className="flex items-center gap-2 text-xs">
                    <span className="w-32 truncate text-muted-foreground">{c.feature.replace(/_/g, ' ')}</span>
                    <span className="relative h-2 flex-1 rounded-full bg-muted"><span className={`absolute top-0 h-2 rounded-full ${c.contribution > 0 ? 'left-1/2 bg-red-500/70' : 'right-1/2 bg-emerald-500/70'}`} style={{ width: `${Math.min(50, Math.abs(c.contribution) * 25)}%` }} /></span>
                    <span className="w-10 text-right tabular-nums">{c.value}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-muted-foreground">{RISK_DISCLAIMER} Model {risk.modelVersion}. Red raises, green lowers the estimate.</p>
            </SectionPanel>
          )}
        </aside>
      </div>
    </>
  );
}
