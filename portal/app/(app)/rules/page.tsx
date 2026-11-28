import Link from 'next/link';
import { Scale, GitBranch, Play, Plus, BookOpen } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { PageHeader, Badge, ValidationBadge, SeverityBadge, SectionPanel } from '@/components/ui';
import { When, Ago } from '@/components/when';
import { Toast } from '@/components/toast';
import { SubmitButton } from '@/components/submit-button';
import { activeRuleset } from '@/clinical/rules/active';
import { createRuleDraft, runRulesNow } from '@/clinical/actions';
import { loadDrugMonitoring, parseRulesetYaml, defaultRulesetYaml } from '@/clinical/config-loader';
import { drugLabel } from '@/clinical/format';

export const metadata = { title: 'Rules' };

const STATUS_CLS: Record<string, string> = { ACTIVE: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', DRAFT: 'bg-muted text-foreground', IN_REVIEW: 'bg-amber-500/10 text-amber-800 dark:text-amber-300', RETIRED: 'bg-muted text-muted-foreground', REJECTED: 'bg-red-500/10 text-red-700 dark:text-red-300' };
const label = (k: string) => k.replace(/_/g, ' ');

export default async function Rules({ searchParams }: { searchParams: Promise<{ queued?: string }> }) {
  const [user, sp] = await Promise.all([requireAuth('NURSE'), searchParams]);
  const [active, versions, counts] = await Promise.all([
    activeRuleset(),
    prisma.ruleSet.findMany({ orderBy: { createdAt: 'desc' }, include: { author: { select: { name: true } }, approver: { select: { name: true } } } }),
    prisma.clinicalFlag.groupBy({ by: ['ruleId'], where: { status: 'OPEN' }, _count: true }),
  ]);
  const dm = loadDrugMonitoring();
  const clinician = hasRole(user.role, 'CLINICIAN');
  const repo = (() => { try { return parseRulesetYaml(defaultRulesetYaml()).ruleset; } catch { return null; } })();
  return (
    <>
      <PageHeader title="Rules" subtitle="The deterministic rules behind every flag. Thresholds and windows are versioned configuration: a clinician drafts a change, backtests it on the cohort, and a clinical lead approves it. No LLM computes a flag." icon={Scale}>
        {clinician && <form action={runRulesNow}><SubmitButton className="btn" pendingText="Queued…"><Play className="h-4 w-4" />Run over the cohort</SubmitButton></form>}
        {clinician && <form action={createRuleDraft}><SubmitButton className="btn btn-primary" pendingText="Creating…"><Plus className="h-4 w-4" />Draft a new version</SubmitButton></form>}
      </PageHeader>
      {sp.queued && <Toast variant="info">The rules are re-running over the whole cohort.</Toast>}
      {clinician && repo && !versions.some((v) => v.version === repo.version) && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
          <Scale className="h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1"><span className="font-medium">Repository configuration {repo.version} is available.</span> {repo.change_note ?? ''} It is not active until it is backtested and approved by a clinical lead.</span>
          <form action={createRuleDraft}><input type="hidden" name="source" value="repository" /><SubmitButton className="btn" pendingText="Creating…"><Plus className="h-4 w-4" />Draft {repo.version}</SubmitButton></form>
        </div>
      )}
      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-4 text-sm">
        <span className="font-medium">Active: {active.config.ruleset.id} {active.version}</span><ValidationBadge validated={active.validated} />
        <span className="text-muted-foreground">· {active.config.ruleset.note}</span>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          {active.config.rules.map((r) => (
            <section key={r.id} id={r.id} className="panel scroll-mt-24 p-4 target:ring-2 target:ring-primary">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-sm font-semibold text-primary">{r.id}</span>
                <h2 className="font-semibold">{r.name}</h2>
                <SeverityBadge severity={r.severity} />
                <Link href={`/worklist?rule=${r.id}${r.severity === 'INFO' ? '&severity=INFO' : ''}`} className="ml-auto text-xs text-muted-foreground hover:text-primary">{counts.find((c) => c.ruleId === r.id)?._count ?? 0} open</Link>
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">{r.description}</p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <dl className="space-y-1 rounded-lg bg-muted/40 p-3 text-xs">
                  {Object.entries({ ...(r.windows ?? {}), ...(r.thresholds ?? {}) }).map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{label(k)}</dt><dd className="font-mono">{typeof v === 'object' ? Object.entries(v as Record<string, unknown>).map(([a, b]) => `${label(a)} ${String(b)}`).join(' · ') : String(v)}</dd></div>)}
                  {r.target_drug_classes && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">drug classes</dt><dd className="font-mono">{r.target_drug_classes.join(', ')}</dd></div>}
                  {r.id === 'R6' && <div className="text-muted-foreground">Per-drug intervals: config/drugs ({Object.keys(dm.drugs).length} drugs)</div>}
                </dl>
                <div className="text-xs">
                  <div className="flex items-center gap-1.5 font-medium"><BookOpen className="h-3.5 w-3.5 text-primary" />{r.citation_key}</div>
                  <p className="mt-1 text-muted-foreground">{r.citation_text}</p>
                  <p className="mt-2 rounded-md border border-border px-2 py-1 font-mono text-[11px] text-muted-foreground">{r.prompt_template}</p>
                </div>
              </div>
            </section>
          ))}
          <SectionPanel icon={Scale} title="Safety monitoring intervals (R6)" text={`config/drugs · version ${dm.version} · ${dm.validation_status.replace(/_/g, ' ')}`}>
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-1.5 font-medium">Drug</th><th className="py-1.5 font-medium">Class</th><th className="py-1.5 text-right font-medium">Every</th><th className="py-1.5 font-medium">Labs</th></tr></thead>
              <tbody>{Object.entries(dm.drugs).map(([d, s]) => <tr key={d} className="border-b border-border/60 last:border-0" title={s.citation}><td className="py-1.5">{drugLabel(d)}</td><td className="py-1.5 text-xs">{s.drug_class}</td><td className="py-1.5 text-right tabular-nums">{s.interval_days} d</td><td className="py-1.5 text-xs">{s.required_labs.join(', ')}</td></tr>)}</tbody></table></div>
          </SectionPanel>
        </div>

        <aside>
          <SectionPanel icon={GitBranch} title="Versions" text="Every flag records the version that produced it.">
            <ul className="space-y-2">
              {versions.map((v) => (
                <li key={v.id}>
                  <Link href={`/rules/versions/${v.id}`} className="block rounded-lg border border-border p-3 transition-colors hover:border-primary/40">
                    <div className="flex items-center justify-between gap-2"><span className="font-mono text-sm font-semibold">{v.version}</span><Badge cls={STATUS_CLS[v.status]}>{v.status.replace('_', ' ').toLowerCase()}</Badge></div>
                    <div className="mt-1 text-xs text-muted-foreground">{v.author?.name ?? 'repository default'} · <Ago date={v.createdAt} />{v.approver ? ` · approved by ${v.approver.name}` : ''}</div>
                    {v.changelog && <p className="mt-1 line-clamp-2 text-xs">{v.changelog}</p>}
                    {v.activatedAt && v.status === 'ACTIVE' && <div className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">active since <When date={v.activatedAt} /></div>}
                  </Link>
                </li>
              ))}
            </ul>
          </SectionPanel>
        </aside>
      </div>
    </>
  );
}
