import { AlertTriangle, Pill, Scale } from 'lucide-react';
import { loadDrugMonitoring, loadRuleset } from '@/clinical/config-loader';
import { Badge, PageHeader, SectionPanel, SeverityBadge } from '@/components/ui';

export default async function RulesViewerPage() {
  const ruleset = loadRuleset();
  const drugs = loadDrugMonitoring();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clinical Rules Engine (Versioned Config)"
        subtitle={`Ruleset ${ruleset.ruleset.id} · Version ${ruleset.ruleset.version} · All defaults are unvalidated until approved by a clinical rheumatology expert.`}
      >
        <Badge cls="bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
          <AlertTriangle className="mr-1 h-3 w-3" />
          Draft — Requires Clinical Validation
        </Badge>
      </PageHeader>

      <SectionPanel icon={Scale} title="Deterministic Rules (R1–R8)" text={ruleset.ruleset.note}>
        <div className="space-y-3">
          {ruleset.rules.map((r) => (
            <div key={r.id} className="rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold">{r.id}</span>
                  <span className="font-semibold">{r.name}</span>
                  <SeverityBadge severity={r.severity} compact />
                  <Badge cls="bg-muted text-muted-foreground">v{r.version}</Badge>
                </div>
                <Badge cls="bg-amber-500/10 text-amber-800 dark:text-amber-300">{r.validation_status.replaceAll('_', ' ')}</Badge>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{r.description}</p>
              <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                <div className="rounded bg-card p-2.5 border border-border">
                  <div className="label mb-1">Parameters & Thresholds</div>
                  <pre className="overflow-x-auto font-mono text-[11px] text-muted-foreground">
                    {JSON.stringify({ windows: r.windows ?? {}, thresholds: r.thresholds ?? {}, target_drug_classes: r.target_drug_classes ?? undefined }, null, 2)}
                  </pre>
                </div>
                <div className="rounded bg-card p-2.5 border border-border">
                  <div className="label mb-1">Guideline Citation ({r.citation_key})</div>
                  <p className="text-muted-foreground">{r.citation_text}</p>
                  <div className="label mt-2 mb-0.5">Review Prompt Template</div>
                  <p className="font-mono text-[11px] text-foreground">{r.prompt_template}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </SectionPanel>

      <SectionPanel icon={Pill} title="Per-Drug Safety Monitoring Intervals (Rule R6)" text={`Config v${drugs.version} · Draft intervals to be verified against Swedish clinic protocols.`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">Drug</th>
                <th className="py-2 pr-4">Class</th>
                <th className="py-2 pr-4">Interval</th>
                <th className="py-2 pr-4">Required Labs</th>
                <th className="py-2">Citation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {Object.entries(drugs.drugs).map(([name, spec]) => (
                <tr key={name}>
                  <td className="py-2 pr-4 font-medium capitalize">{name}</td>
                  <td className="py-2 pr-4"><Badge cls="bg-secondary text-secondary-foreground">{spec.drug_class}</Badge></td>
                  <td className="py-2 pr-4 font-mono">{spec.interval_days} days</td>
                  <td className="py-2 pr-4 font-mono">{spec.required_labs.join(', ')}</td>
                  <td className="py-2 text-muted-foreground">{spec.citation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionPanel>
    </div>
  );
}
