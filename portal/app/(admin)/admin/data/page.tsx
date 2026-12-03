import { Database, CalendarClock, RefreshCw, TriangleAlert, Sparkles } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader, Stat, SectionPanel, Badge } from '@/components/ui';
import { When } from '@/components/when';
import { Toast } from '@/components/toast';
import { SubmitButton } from '@/components/submit-button';
import { regenerateCohortAction, reanchorCohortAction, primeDemoAction } from '@/clinical/actions';
import { cohortLagDays } from '@/clinical/data/cohort';
import { loadSyntheticConfig } from '@/clinical/config-loader';
import { RULE_SHORT } from '@/clinical/format';

export const metadata = { title: 'Synthetic data' };

export default async function DataAdmin({ searchParams }: { searchParams: Promise<{ queued?: string; reanchored?: string; error?: string; primed?: string }> }) {
  const [sp] = await Promise.all([searchParams, requireAuth('ADMIN')]);
  const cfg = loadSyntheticConfig();
  const [meta, patients, encounters, observations, notes, meds, facts, lag, archetypes, labels] = await Promise.all([
    prisma.setting.findUnique({ where: { key: 'cohort.meta' } }),
    prisma.patient.count(), prisma.encounter.count(), prisma.observation.count(), prisma.clinicalNote.count(), prisma.medicationStatement.count(), prisma.extractedFact.count(),
    cohortLagDays(),
    prisma.patient.groupBy({ by: ['archetype'], _count: true }),
    prisma.$queryRaw<{ rule: string; active: number; ever: number }[]>`
      SELECT l->>'ruleId' AS rule, count(DISTINCT p.id) FILTER (WHERE l->>'endDate' IS NULL)::int AS active, count(DISTINCT p.id)::int AS ever
      FROM "Patient" p, jsonb_array_elements(p."groundTruth"->'labels') l GROUP BY 1 ORDER BY 1`,
  ]);
  const m = meta?.value as { seed: number; size: number; referenceDate: string; generatedAt: string; simulator: string } | undefined;
  return (
    <>
      <PageHeader title="Synthetic data" subtitle="The cohort is simulated, never real: a latent disease process per patient, a treat-to-target clinician model, and notes written from the result. Ground truth stays here; the rules never see it." icon={Database} />
      {sp.queued && <Toast variant="info">Regenerating the cohort. It takes about a minute; the rules re-run when it is done.</Toast>}
      {sp.reanchored && <Toast>{`Shifted every date by ${sp.reanchored} days. The rules are re-running.`}</Toast>}
      {sp.error && <Toast variant="error">{sp.error}</Toast>}
      {sp.primed && <Toast variant="info">Preparing demo content: briefs, explanations, the clinic brief and an evaluation. Follow it under Background jobs.</Toast>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Patients" value={patients.toLocaleString()} />
        <Stat label="Visits" value={encounters.toLocaleString()} hint={`${(encounters / Math.max(1, patients)).toFixed(1)} per patient`} />
        <Stat label="Measurements" value={observations.toLocaleString()} />
        <Stat label="Notes" value={notes.toLocaleString()} hint={`${facts.toLocaleString()} extracted facts`} />
        <Stat label="Regimens" value={meds.toLocaleString()} />
        <Stat label="Reference date" value={m ? m.referenceDate.slice(0, 10) : '—'} hint={lag ? `${lag} days behind today` : 'today'} tone={lag ? 'text-amber-700 dark:text-amber-400' : undefined} />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <SectionPanel icon={CalendarClock} title="Anchor to today" text="Shift every date in the cohort (and its ground truth) so the reference date is today. Appointments land on today’s calendar and time-based rules see the same intervals.">
          {lag > 0 ? (
            <form action={reanchorCohortAction} className="flex items-center gap-3"><SubmitButton className="btn btn-primary" pendingText="Shifting…"><CalendarClock className="h-4 w-4" />Shift {lag} days forward</SubmitButton></form>
          ) : <p className="text-sm text-muted-foreground">The cohort is anchored to today.</p>}
          {m && <p className="mt-3 text-xs text-muted-foreground">Generated <When date={m.generatedAt} time /> · seed {m.seed} · {m.size} patients · {m.simulator}</p>}
        </SectionPanel>
        <SectionPanel icon={Sparkles} title="Prepare demo content" text="Generate ahead of time what a walkthrough touches: pre-visit briefs for the next three days’ visits and the demo patients, flag explanations, LLM extraction for the demo patients, the weekly clinic brief, the risk model, a full evaluation, and a synthetic review history (about 30% of other patients’ flags acknowledged or dismissed with reasons, following the ground truth and marked synthetic) for the override rates." className="xl:col-span-3">
          <form action={primeDemoAction} className="flex flex-wrap items-center gap-3"><SubmitButton className="btn btn-primary" pendingText="Queued…"><Sparkles className="h-4 w-4" />Prepare demo content</SubmitButton><span className="text-xs text-muted-foreground">Uses live models through LMGuard (a few minutes, a few cents). Then switch on demo mode in Configuration → Pipeline to freeze it.</span></form>
        </SectionPanel>
        <SectionPanel icon={RefreshCw} title="Regenerate" text="Wipe every patient (and their flags, briefs, chats and questionnaires) and simulate a new cohort. Same seed and size give the same patients." className="xl:col-span-2">
          <form action={regenerateCohortAction} className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm"><span className="label">Patients</span><input name="size" type="number" min={50} max={5000} defaultValue={m?.size ?? cfg.default_cohort_size} className="input h-9 w-28" /></label>
            <label className="grid gap-1 text-sm"><span className="label">Seed</span><input name="seed" type="number" defaultValue={m?.seed ?? cfg.default_seed} className="input h-9 w-36" /></label>
            <label className="grid gap-1 text-sm"><span className="label">Type REGENERATE</span><input name="confirm" required className="input h-9 w-40 font-mono" autoComplete="off" /></label>
            <SubmitButton className="btn btn-danger h-9" pendingText="Queued…"><TriangleAlert className="h-4 w-4" />Regenerate</SubmitButton>
          </form>
          {(archetypes.find((x) => x.archetype === 'registered')?._count ?? 0) > 0 && <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">This also wipes the {archetypes.find((x) => x.archetype === 'registered')!._count} patient(s) registered in the Portal and everything recorded for them.</p>}
          <p className="mt-3 text-xs text-muted-foreground">Simulator {cfg.version} ({cfg.validation_status.replace(/_/g, ' ')}): parameters in config/synthetic/ra-cohort.v2.yaml, to be validated by a clinical expert.</p>
        </SectionPanel>
        <SectionPanel icon={Database} title="Archetypes" text="Behaviour the simulator gives patients and their clinicians (inertia, adherence, tapering). They shape what happens; they are not labels.">
          <div className="flex flex-wrap gap-1.5">{archetypes.sort((a, b) => b._count - a._count).map((a) => <Badge key={a.archetype} cls="bg-muted text-foreground">{a.archetype.replace(/_/g, ' ')} · {a._count}</Badge>)}</div>
        </SectionPanel>
        <SectionPanel icon={Database} title="Ground-truth labels" text="From the latent disease state and the true care process: patients with the condition today, and ever." className="xl:col-span-2">
          <table className="w-full text-sm"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-1.5 font-medium">Rule</th><th className="py-1.5 text-right font-medium">True today</th><th className="py-1.5 text-right font-medium">Ever</th></tr></thead>
            <tbody>{labels.map((l) => <tr key={l.rule} className="border-b border-border/60 last:border-0"><td className="py-1.5">{l.rule} <span className="text-xs text-muted-foreground">{RULE_SHORT[l.rule]}</span></td><td className="py-1.5 text-right tabular-nums">{l.active}</td><td className="py-1.5 text-right tabular-nums">{l.ever}</td></tr>)}</tbody></table>
        </SectionPanel>
      </div>
    </>
  );
}
