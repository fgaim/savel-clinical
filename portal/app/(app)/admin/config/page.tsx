import { SlidersHorizontal } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { config } from '@/lib/config';
import { loadDrugMonitoring, loadRuleset, loadSyntheticConfig } from '@/clinical/config-loader';
import { Badge, PageHeader, SectionPanel } from '@/components/ui';

async function probe(url: string): Promise<'healthy' | 'unreachable'> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return r.ok ? 'healthy' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

export default async function AdminConfigPage() {
  await requireAuth('ADMIN');
  const rs = loadRuleset();
  const drugs = loadDrugMonitoring();
  const synth = loadSyntheticConfig();

  const [pyStatus, pdfStatus, lmStatus] = await Promise.all([
    probe(`${config.pyUrl()}/health`),
    probe(`${config.pdfUrl()}/health`),
    probe(`${config.llm.apiUrl().replace(/\/v1$/, '')}/health/liveliness`),
  ]);

  const rows = [
    ['Application URL', config.appUrl()],
    ['LLM Enabled', String(config.llm.enabled())],
    ['LMGuard Gateway URL', config.llm.apiUrl()],
    ['Primary LLM Model', config.llm.primaryModel()],
    ['Writer LLM Model', config.llm.writerModel()],
    ['Fallback LLM Model', config.llm.fallbackModel()],
    ['Clinical Ruleset', `${rs.ruleset.id} · v${rs.ruleset.version} (${rs.ruleset.validation_status})`],
    ['Drug Monitoring Config', `v${drugs.version} (${Object.keys(drugs.drugs).length} drugs)`],
    ['Synthetic Cohort Config', `v${synth.version} · seed ${synth.default_seed} · default N=${synth.default_cohort_size}`],
  ];

  const services = [
    { name: 'LMGuard (LiteLLM)', url: config.llm.apiUrl(), status: lmStatus },
    { name: 'clinical-py (Risk & PubMed)', url: config.pyUrl(), status: pyStatus },
    { name: 'WeasyPrint (PDF)', url: config.pdfUrl(), status: pdfStatus },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Configuration' }]}
        title="Platform & Clinical Configuration"
        subtitle="Secrets come from environment variables only; clinical thresholds live in versioned YAML files."
      />

      <SectionPanel icon={SlidersHorizontal} title="Sidecar Connectivity">
        <div className="grid gap-3 sm:grid-cols-3">
          {services.map((s) => (
            <div key={s.name} className="rounded-lg border border-border bg-muted/20 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{s.name}</span>
                <Badge cls={s.status === 'healthy' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/15 text-red-700'}>
                  {s.status}
                </Badge>
              </div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground">{s.url}</div>
            </div>
          ))}
        </div>
      </SectionPanel>

      <SectionPanel icon={SlidersHorizontal} title="Runtime Parameters">
        <dl className="divide-y divide-border text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex flex-wrap justify-between gap-2 py-2.5">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-mono text-xs">{v}</dd>
            </div>
          ))}
        </dl>
      </SectionPanel>
    </div>
  );
}
