import { revalidatePath } from 'next/cache';
import { CheckCircle2, Cpu, FlaskConical, Play, Scale, ShieldCheck } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { generateSyntheticCohort } from '@/clinical/synthetic/generator';
import { runFullEvaluation, type FullEvalResult } from '@/clinical/eval/harness';
import { Badge, PageHeader, SectionPanel, Stat } from '@/components/ui';
import type { Prisma } from '@/generated/prisma/client';

export default async function EvaluationDashboardPage() {
  const latest = await prisma.evalRun.findFirst({ orderBy: { createdAt: 'desc' } });
  const metrics = (latest?.metrics ?? null) as FullEvalResult | null;

  async function runNow() {
    'use server';
    const user = await requireAuth('CLINICIAN');
    const cohort = generateSyntheticCohort(200, 20261128);
    const res = await runFullEvaluation(cohort);
    await prisma.evalRun.create({
      data: {
        kind: 'full',
        model: 'manual-eval',
        rulesVer: res.rulesVer,
        passed: res.passed,
        metrics: res as unknown as Prisma.InputJsonValue,
        report: res.report,
      },
    });
    await audit(user.id, 'eval.run', 'cohort:200', { passed: res.passed, rulesVer: res.rulesVer });
    revalidatePath('/eval');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Evaluation Dashboard"
        subtitle="Measured continuously against the synthetic ground-truth manifest (Section 5)."
      >
        <form action={runNow}>
          <button type="submit" className="btn btn-primary">
            <Play className="h-4 w-4" />
            Run Evaluation Now
          </button>
        </form>
      </PageHeader>

      {!metrics ? (
        <div className="panel p-8 text-center text-sm text-muted-foreground">No evaluation run recorded yet. Click &ldquo;Run Evaluation Now&rdquo;.</div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Rules Macro Precision / Recall"
              value={`${Math.round(metrics.rules.macroPrecision * 100)}% / ${Math.round(metrics.rules.macroRecall * 100)}%`}
              tone="text-emerald-600 dark:text-emerald-400"
              icon={Scale}
              hint={`Avg ${metrics.rules.avgLatencyMsPerPatient} ms/patient`}
            />
            <Stat
              label="Conflict Detection Rate"
              value={`${Math.round(metrics.extraction.conflictDetectionRate * 100)}%`}
              icon={CheckCircle2}
              hint={`${metrics.extraction.conflictsFound}/${metrics.extraction.conflictsExpected} note conflicts caught`}
            />
            <Stat
              label="Summary Source-Link Rate"
              value={`${Math.round(metrics.summaries.sourceLinkRate * 100)}%`}
              icon={ShieldCheck}
              hint={`${metrics.summaries.claimsLinked} linked · ${metrics.summaries.claimsDropped} dropped · guardrail ${Math.round(metrics.summaries.guardrailPassRate * 100)}%`}
            />
            <Stat
              label="Synthetic Risk AUROC"
              value={metrics.riskModel.auroc.toFixed(3)}
              icon={FlaskConical}
              hint={`Brier ${metrics.riskModel.brierScore.toFixed(3)} · Experimental (synthetic only)`}
            />
          </div>

          <SectionPanel icon={Scale} title="Per-Rule Evaluation vs. Synthetic Ground Truth" text={`Ruleset v${metrics.rulesVer} across ${metrics.cohortSize} synthetic RA patients.`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-4">Rule</th>
                    <th className="py-2 pr-4">TP</th>
                    <th className="py-2 pr-4">FP</th>
                    <th className="py-2 pr-4">FN</th>
                    <th className="py-2 pr-4">Precision</th>
                    <th className="py-2 pr-4">Recall</th>
                    <th className="py-2">F1</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono">
                  {metrics.rules.perRule.map((r) => (
                    <tr key={r.ruleId}>
                      <td className="py-2 pr-4 font-semibold">{r.ruleId}</td>
                      <td className="py-2 pr-4">{r.tp}</td>
                      <td className="py-2 pr-4">{r.fp}</td>
                      <td className="py-2 pr-4">{r.fn}</td>
                      <td className="py-2 pr-4">{(r.precision * 100).toFixed(1)}%</td>
                      <td className="py-2 pr-4">{(r.recall * 100).toFixed(1)}%</td>
                      <td className="py-2">{(r.f1 * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionPanel>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionPanel icon={FlaskConical} title="Experimental Synthetic Risk Model Calibration" text={metrics.riskModel.disclaimer}>
              <div className="mb-3 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                {metrics.riskModel.disclaimer}
              </div>
              <table className="w-full text-left text-xs font-mono">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-1.5">Predicted Bin</th>
                    <th className="py-1.5">N</th>
                    <th className="py-1.5">Mean Pred</th>
                    <th className="py-1.5">Observed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {metrics.riskModel.calibration.map((b) => (
                    <tr key={b.bin}>
                      <td className="py-1.5">{b.bin}</td>
                      <td className="py-1.5">{b.count}</td>
                      <td className="py-1.5">{b.mean_predicted.toFixed(3)}</td>
                      <td className="py-1.5">{b.observed_rate.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SectionPanel>

            <SectionPanel icon={Cpu} title="Projected LLM Cost per Patient / Month" text="Assuming ~1 outpatient visit per 3 months (extraction + pre-visit summary + Q&A via LMGuard).">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-1.5">Model</th>
                    <th className="py-1.5">Routing</th>
                    <th className="py-1.5 text-right">Est. USD / pt / mo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {metrics.costEstimate.map((c) => (
                    <tr key={c.model}>
                      <td className="py-1.5 font-mono font-medium">{c.model}</td>
                      <td className="py-1.5 text-muted-foreground">{c.provider}</td>
                      <td className="py-1.5 text-right font-mono">
                        {c.usdPerPatientPerMonth === 0 ? <Badge cls="bg-emerald-500/15 text-emerald-700">$0 (local)</Badge> : `$${c.usdPerPatientPerMonth.toFixed(4)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SectionPanel>
          </div>
        </>
      )}
    </div>
  );
}
