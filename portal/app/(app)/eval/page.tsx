import Link from 'next/link';
import { FlaskConical, Play, ListChecks, Quote, ShieldCheck, MessagesSquare, Sparkles, Gauge, FileText } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { runEvaluation } from '@/app/actions';
import { PageHeader, Stat, SectionPanel, Badge, Empty, ExperimentalBadge } from '@/components/ui';
import { Markdown } from '@/components/markdown';
import { Toast } from '@/components/toast';
import { When, Ago } from '@/components/when';
import { EChart } from '@/components/clinical/echart';
import { RULE_SHORT } from '@/clinical/format';
import type { RuleMetric } from '@/clinical/eval/harness';

export const metadata = { title: 'Evaluation' };

type Ext = { precision: number | null; recall: number | null; f1: number | null; byType: Record<string, { precision: number | null; recall: number | null }>; notes: number; conflictsPlanted: number; conflictsDetected: number; model?: string };
type Metrics = {
  rules: { version: string; patients: number; dates?: number; perRule: RuleMetric[]; macroPrecision: number; macroRecall: number; msPerPatient: number; openFlagsPerPatient: number };
  extraction: Record<string, Ext>;
  summaries: { summaries: number; claimsTotal: number; claimsKept: number; claimsDropped: number; sourceLinkedShare: number | null; guardrailPassRate: number | null; llmShare: number | null; verifier: { catchRate?: number | null; plantedFalse?: number; caught?: number; keepRate?: number | null; skipped?: string; error?: string } };
  qa: null | { skipped?: string; questions: number; citationCorrect?: number; supported?: number; abstentionCorrect?: number; unsupported?: number; rows?: { q: string; expect: string; cited: string[]; correct: boolean; answer?: string }[] };
  risk: { ok: boolean; error?: string; model_version?: string; metrics?: { n: number; positives: number; auroc: number; auroc_fold_mean: number | null; auroc_fold_sd: number | null; auroc_baseline_logreg: number; brier: number; external?: { n: number; auroc: number | null }; development_cohort?: { patients: number }; calibration: { bin: string; count: number; mean_predicted: number; observed_rate: number }[] }; importance?: { feature: string; importance: number }[] };
  cost: { perPatientMonth: Record<string, number>; byModel: { model: string; local: boolean; calls: number; costPerCall: Record<string, number | null>; latencyMs: Record<string, number | null>; usdPerPatientMonth: number }[] };
  ms: number;
};

const pctOrDash = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n * 100)}%`);

export default async function Eval({ searchParams }: { searchParams: Promise<{ queued?: string; run?: string }> }) {
  const [user, sp] = await Promise.all([requireAuth('CLINICIAN'), searchParams]);
  const runs = await prisma.evalRun.findMany({ orderBy: { createdAt: 'desc' }, take: 12, select: { id: true, createdAt: true, passed: true, rulesVer: true } });
  const current = runs.length ? await prisma.evalRun.findUnique({ where: { id: sp.run ?? runs[0]!.id } }) : null;
  const m = current?.metrics as unknown as Metrics | undefined;
  return (
    <>
      <PageHeader title="Evaluation" subtitle="Measured against the synthetic ground truth, which comes from the simulation’s latent disease state, never from the rules. Run after any rule, prompt or model change." icon={FlaskConical}>
        {hasRole(user.role, 'CLINICIAN') && <form action={runEvaluation}><button className="btn btn-primary"><Play className="h-4 w-4" />Run evaluation</button></form>}
      </PageHeader>
      {sp.queued && <Toast variant="info">Evaluation started. Rules and extraction take a minute; with live models, Q&A and the verifier take a few more.</Toast>}
      {!current || !m ? <Empty icon={FlaskConical}>No evaluation yet. Run one: it scores the rules, extraction, summaries, Q&A and the experimental risk model.</Empty> : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Run <When date={current.createdAt} time /> · rules {m.rules.version} · {m.rules.patients} patients · {Math.round(m.ms / 1000)} s</span>
            {runs.length > 1 && <span className="ml-auto flex flex-wrap gap-1">{runs.map((r) => <Link key={r.id} href={`/eval?run=${r.id}`} className={`rounded-md border px-2 py-0.5 ${r.id === current.id ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border hover:bg-muted'}`}><Ago date={r.createdAt} /></Link>)}</span>}
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Rules precision" value={pctOrDash(m.rules.macroPrecision)} hint="macro, R2–R8" icon={ListChecks} />
            <Stat label="Rules recall" value={pctOrDash(m.rules.macroRecall)} hint="macro, R2–R8" icon={ListChecks} />
            <Stat label="Extraction F1" value={pctOrDash(m.extraction.llm?.f1 ?? m.extraction.baseline?.f1)} hint={m.extraction.llm ? `LLM · baseline ${pctOrDash(m.extraction.baseline?.f1)}` : 'baseline'} icon={Quote} />
            <Stat label="Sourced claims" value={pctOrDash(m.summaries.sourceLinkedShare)} hint={`target 100% · ${m.summaries.summaries} briefs`} icon={ShieldCheck} />
            <Stat label="Q&A citations" value={m.qa && m.qa.supported ? `${m.qa.citationCorrect}/${m.qa.supported}` : '—'} hint={m.qa?.skipped ?? (m.qa?.unsupported ? `${m.qa.abstentionCorrect}/${m.qa.unsupported} declined correctly` : '')} icon={MessagesSquare} />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-3">
            <SectionPanel icon={ListChecks} title="Rules against the ground truth" text={`${m.rules.dates ? `Each patient scored at ${m.rules.dates} dates over the past year (every 4 weeks), pooled.` : 'Patient level, today.'} Lead time: days from labelled onset to the first firing in a 12-month backtest. ${m.rules.msPerPatient} ms per patient; ${m.rules.openFlagsPerPatient} open flags per patient (alert burden).`} className="xl:col-span-2">
              <EChart label="Precision and recall per rule" height={240} option={{
                grid: { left: 36, right: 12, top: 30, bottom: 24 }, legend: { top: 0, right: 0 }, tooltip: { trigger: 'axis' },
                xAxis: { type: 'category', data: m.rules.perRule.map((r) => r.ruleId) }, yAxis: { type: 'value', min: 0, max: 1 },
                series: [{ name: 'Precision', type: 'bar', color: '#0d9488', data: m.rules.perRule.map((r) => r.precision) }, { name: 'Recall', type: 'bar', color: '#0ea5e9', data: m.rules.perRule.map((r) => r.recall) }],
              }} />
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-2 font-medium">Rule</th><th className="py-2 text-right font-medium">TP</th><th className="py-2 text-right font-medium">FP</th><th className="py-2 text-right font-medium">FN</th><th className="py-2 text-right font-medium">Precision</th><th className="py-2 text-right font-medium">Recall</th><th className="py-2 text-right font-medium">F1</th><th className="py-2 text-right font-medium">Median lead</th><th className="py-2 text-right font-medium">Detected</th></tr></thead>
                  <tbody>{m.rules.perRule.map((r) => <tr key={r.ruleId} className="border-b border-border/60 last:border-0"><td className="py-1.5"><span className="font-medium">{r.ruleId}</span> <span className="text-xs text-muted-foreground">{RULE_SHORT[r.ruleId]}</span></td><td className="py-1.5 text-right tabular-nums">{r.tp}</td><td className="py-1.5 text-right tabular-nums">{r.fp}</td><td className="py-1.5 text-right tabular-nums">{r.fn}</td><td className="py-1.5 text-right tabular-nums">{pctOrDash(r.precision)}</td><td className="py-1.5 text-right tabular-nums">{pctOrDash(r.recall)}</td><td className="py-1.5 text-right tabular-nums">{r.f1 ?? '—'}</td><td className="py-1.5 text-right tabular-nums">{r.leadMedianDays == null ? '—' : `${r.leadMedianDays} d`}</td><td className="py-1.5 text-right tabular-nums">{r.detected}/{r.episodes}</td></tr>)}</tbody>
                </table>
              </div>
            </SectionPanel>

            <SectionPanel icon={Quote} title="Note extraction" text="Field-level precision and recall on a fixed sample of notes; planted note-vs-record contradictions detected. The regex baseline was written against the simulator's note templates, so it has a home advantage here; on real notes (free phrasing, negation, Swedish shorthand) the LLM is expected to lead.">
              <div className="space-y-3">
                {Object.entries(m.extraction).map(([k, e]) => (
                  <div key={k} className="rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between"><span className="font-medium">{k === 'llm' ? `LLM (${e.model})` : 'Baseline (regex)'}</span><span className="text-xs text-muted-foreground">{e.notes} notes</span></div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-center text-sm"><div><div className="font-semibold tabular-nums">{pctOrDash(e.precision)}</div><div className="text-[10px] text-muted-foreground">precision</div></div><div><div className="font-semibold tabular-nums">{pctOrDash(e.recall)}</div><div className="text-[10px] text-muted-foreground">recall</div></div><div><div className="font-semibold tabular-nums">{e.conflictsDetected}/{e.conflictsPlanted}</div><div className="text-[10px] text-muted-foreground">conflicts</div></div></div>
                    <div className="mt-2 flex flex-wrap gap-1">{Object.entries(e.byType).map(([t, v]) => <Badge key={t} cls="bg-muted text-muted-foreground">{t.replace('_', ' ')} {pctOrDash(v.recall)}</Badge>)}</div>
                  </div>
                ))}
              </div>
            </SectionPanel>

            <SectionPanel icon={ShieldCheck} title="Summaries and the verifier" text="Every kept claim must cite a source. The verifier is tested on planted false claims.">
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between"><dt className="text-muted-foreground">Briefs measured</dt><dd className="tabular-nums">{m.summaries.summaries}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Kept claims with a source</dt><dd className="font-medium tabular-nums">{pctOrDash(m.summaries.sourceLinkedShare)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Claims dropped by verification</dt><dd className="tabular-nums">{m.summaries.claimsDropped} of {m.summaries.claimsTotal}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">No-instruction guardrail</dt><dd className="tabular-nums">{pctOrDash(m.summaries.guardrailPassRate)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Planted false claims caught</dt><dd className="font-medium tabular-nums">{m.summaries.verifier.catchRate != null ? `${m.summaries.verifier.caught}/${m.summaries.verifier.plantedFalse}` : m.summaries.verifier.skipped ?? m.summaries.verifier.error ?? '—'}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">True claims kept</dt><dd className="tabular-nums">{pctOrDash(m.summaries.verifier.keepRate)}</dd></div>
              </dl>
            </SectionPanel>

            <SectionPanel icon={MessagesSquare} title="Evidence Q&A" text="Hand-written questions (config/eval/qa-questions.yaml): cites the expected source, or declines." className="xl:col-span-2">
              {!m.qa?.rows ? <p className="text-sm text-muted-foreground">{m.qa?.skipped ?? 'Not run.'}</p> : (
                <ul className="divide-y divide-border text-sm">{m.qa.rows.map((r) => <li key={r.q} className="flex items-start gap-3 py-2"><Badge cls={r.correct ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/10 text-red-700 dark:text-red-300'}>{r.correct ? 'pass' : 'fail'}</Badge><span className="flex-1">{r.q}<span className="block text-xs text-muted-foreground">expected {r.expect} · cited {r.cited.join(', ') || 'nothing'}</span>{r.answer && <details className="mt-1 text-xs"><summary className="disclosure">Answer</summary><p className="mt-1 text-muted-foreground">{r.answer}…</p></details>}</span></li>)}</ul>
              )}
            </SectionPanel>

            <SectionPanel icon={Sparkles} title="Risk model" text="Flare within 12 months after tapering. Out-of-fold predictions (5 folds).">
              <div className="-mt-2 mb-3"><ExperimentalBadge /></div>
              {!m.risk.ok || !m.risk.metrics ? <p className="text-sm text-muted-foreground">Not trained: {m.risk.error}</p> : (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center text-sm">
                    <div className="rounded-lg bg-muted/50 p-2"><div className="text-lg font-semibold tabular-nums">{m.risk.metrics.auroc}</div><div className="text-[10px] text-muted-foreground">AUROC</div></div>
                    <div className="rounded-lg bg-muted/50 p-2"><div className="text-lg font-semibold tabular-nums">{m.risk.metrics.auroc_baseline_logreg}</div><div className="text-[10px] text-muted-foreground">logistic baseline</div></div>
                    <div className="rounded-lg bg-muted/50 p-2"><div className="text-lg font-semibold tabular-nums">{m.risk.metrics.brier}</div><div className="text-[10px] text-muted-foreground">Brier</div></div>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">Developed on {m.risk.metrics.n} tapers in a separate synthetic cohort{m.risk.metrics.development_cohort ? ` of ${m.risk.metrics.development_cohort.patients.toLocaleString()} patients` : ''} ({m.risk.metrics.positives} flares) · fold AUROC {m.risk.metrics.auroc_fold_mean} ± {m.risk.metrics.auroc_fold_sd}{m.risk.metrics.external ? <> · <span className="font-medium text-foreground">external validation on this clinic’s {m.risk.metrics.external.n} tapers: AUROC {m.risk.metrics.external.auroc ?? '—'}</span></> : null}</p>
                  <EChart label="Calibration" height={200} option={{
                    grid: { left: 40, right: 12, top: 24, bottom: 28 }, legend: { top: 0, right: 0 }, tooltip: { trigger: 'axis' },
                    xAxis: { type: 'category', data: m.risk.metrics.calibration.map((c) => c.bin), name: 'predicted' }, yAxis: { type: 'value', min: 0, max: 1 },
                    series: [{ name: 'Predicted', type: 'line', color: '#94a3b8', data: m.risk.metrics.calibration.map((c) => c.mean_predicted) }, { name: 'Observed', type: 'line', color: '#c026d3', data: m.risk.metrics.calibration.map((c) => c.observed_rate) }],
                  }} />
                  {m.risk.importance && <div className="mt-2 flex flex-wrap gap-1">{m.risk.importance.slice(0, 6).map((i) => <Badge key={i.feature} cls="bg-muted text-muted-foreground">{i.feature.replace(/_/g, ' ')} {i.importance.toFixed(3)}</Badge>)}</div>}
                  <p className="mt-2 text-[11px] text-muted-foreground">Trained on synthetic data: it can only learn what the simulator encodes. A pipeline check, not a clinical model.</p>
                </>
              )}
            </SectionPanel>

            <SectionPanel icon={Gauge} title="Cost and latency per model" text={`LLM workload per patient-month: ${m.cost.perPatientMonth.extractions} extractions, ${m.cost.perPatientMonth.summaries} briefs, ${m.cost.perPatientMonth.explanations} explanations (from the cohort's last 12 months).`} className="xl:col-span-3">
              {!m.cost.byModel.length ? <p className="text-sm text-muted-foreground">No LLM calls in the last 30 days yet.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-2 font-medium">Model</th><th className="py-2 text-right font-medium">Calls</th><th className="py-2 text-right font-medium">$ / extraction</th><th className="py-2 text-right font-medium">$ / brief</th><th className="py-2 text-right font-medium">Extraction latency</th><th className="py-2 text-right font-medium">Brief latency</th><th className="py-2 text-right font-medium">$ / patient-month</th></tr></thead>
                    <tbody>{m.cost.byModel.map((b) => <tr key={b.model} className="border-b border-border/60 last:border-0"><td className="py-1.5 font-medium">{b.model}{b.local && <Badge cls="ml-2 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">local</Badge>}</td><td className="py-1.5 text-right tabular-nums">{b.calls}</td><td className="py-1.5 text-right tabular-nums">{b.costPerCall.extraction?.toFixed(5) ?? '—'}</td><td className="py-1.5 text-right tabular-nums">{b.costPerCall.summary?.toFixed(5) ?? '—'}</td><td className="py-1.5 text-right tabular-nums">{b.latencyMs.extraction ? `${(b.latencyMs.extraction / 1000).toFixed(1)} s` : '—'}</td><td className="py-1.5 text-right tabular-nums">{b.latencyMs.summary ? `${(b.latencyMs.summary / 1000).toFixed(1)} s` : '—'}</td><td className="py-1.5 text-right font-medium tabular-nums">${b.usdPerPatientMonth.toFixed(4)}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </SectionPanel>
          </div>

          <details className="panel mt-6 p-5">
            <summary className="disclosure font-medium"><FileText className="h-4 w-4" />Report (Markdown)</summary>
            <div className="mt-3"><Markdown>{current.report}</Markdown></div>
          </details>
        </>
      )}
    </>
  );
}
