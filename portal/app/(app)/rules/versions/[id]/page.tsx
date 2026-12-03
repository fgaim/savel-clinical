import { notFound } from 'next/navigation';
import { byRuleId } from '@/clinical/rules/backtest';
import { GitBranch, FlaskConical, Send, CheckCircle2, Undo2, Save, ShieldCheck, Loader2 } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { lineDiff, hunks } from '@/lib/diff';
import { PageHeader, Badge, SectionPanel, ValidationBadge } from '@/components/ui';
import { When, Ago } from '@/components/when';
import { Toast } from '@/components/toast';
import { SubmitButton } from '@/components/submit-button';
import { AutoRefresh } from '@/components/auto-refresh';
import { saveRuleDraft, backtestRuleDraft, submitRuleDraft, decideRuleSet } from '@/clinical/actions';
import type { Backtest } from '@/clinical/rules/backtest';
import { RULE_SHORT } from '@/clinical/format';

export const metadata = { title: 'Rule version' };

const SAVED: Record<string, string> = { '1': 'Saved. The backtest is running against the cohort.', submitted: 'Submitted for clinical approval.', approve: 'Approved and activated. The rules are re-running over the cohort.', return: 'Returned to the author with your note.' };
const pct = (n: number | null) => (n == null ? '—' : `${Math.round(n * 100)}%`);
const delta = (a: number | null, b: number | null) => (a == null || b == null ? '' : b - a > 0.0005 ? `+${Math.round((b - a) * 100)}` : b - a < -0.0005 ? `${Math.round((b - a) * 100)}` : '');

export default async function RuleVersion({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string; backtesting?: string }> }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireAuth('NURSE')]);
  const rs = await prisma.ruleSet.findUnique({ where: { id }, include: { author: { select: { id: true, name: true } }, approver: { select: { name: true } } } });
  if (!rs) notFound();
  const active = await prisma.ruleSet.findFirst({ where: { status: 'ACTIVE' }, orderBy: { activatedAt: 'desc' } });
  const audit = await prisma.auditLog.findMany({ where: { target: `ruleset:${rs.id}` }, orderBy: { at: 'desc' }, take: 12, include: { actor: { select: { name: true } } } });
  const editable = (rs.status === 'DRAFT' || rs.status === 'REJECTED') && hasRole(user.role, 'CLINICIAN');
  const canDecide = rs.status === 'IN_REVIEW' && hasRole(user.role, 'CLINICAL_LEAD') && rs.authorId !== user.id;
  const diff = active && active.id !== rs.id ? hunks(lineDiff(active.yaml, rs.yaml)) : [];
  const bt = rs.backtest as unknown as Backtest | null;
  const waiting = (sp.saved === '1' || sp.backtesting) && (!bt || new Date(bt.at) < rs.updatedAt);
  return (
    <>
      {waiting && <AutoRefresh everyMs={4000} forMs={120_000} />}
      {sp.saved && <Toast>{SAVED[sp.saved] ?? 'Saved.'}</Toast>}
      {sp.error && <Toast variant="error">{sp.error}</Toast>}
      <PageHeader crumbs={[{ label: 'Rules', href: '/rules' }, { label: rs.version }]} title={`Rule set ${rs.version}`}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Badge cls="bg-muted text-foreground">{rs.status.replace('_', ' ').toLowerCase()}</Badge><ValidationBadge validated={rs.clinicallyValidated} /><span className="text-muted-foreground">by {rs.author?.name ?? 'repository default'} · <Ago date={rs.createdAt} /></span></span>} icon={GitBranch} />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {editable ? (
            <form action={saveRuleDraft} className="panel space-y-3 p-5">
              <input type="hidden" name="id" value={rs.id} />
              <label className="block text-sm font-medium">What changes, and why<textarea name="changelog" defaultValue={rs.changelog ?? ''} rows={2} className="input mt-1" placeholder="e.g. Tapering review after 12 months of remission instead of 6, per local protocol" /></label>
              <label className="block text-sm font-medium">Configuration (YAML)<textarea name="yaml" defaultValue={rs.yaml} rows={28} spellCheck={false} className="input mt-1 font-mono text-xs leading-5" /></label>
              <div className="flex flex-wrap items-center gap-2"><SubmitButton className="btn btn-primary" pendingText="Validating…"><Save className="h-4 w-4" />Save and backtest</SubmitButton><span className="text-xs text-muted-foreground">Checked against the rule schema on save. Version numbers must be new.</span></div>
            </form>
          ) : (
            <section className="panel p-5"><h2 className="mb-2 font-semibold">Configuration</h2>{rs.changelog && <p className="mb-3 text-sm">{rs.changelog}</p>}<pre className="max-h-[32rem] overflow-auto rounded-lg bg-muted/50 p-3 text-xs leading-5">{rs.yaml}</pre></section>
          )}

          {diff.length > 0 && (
            <section className="panel p-5">
              <h2 className="mb-3 font-semibold">Changes against the active version ({active!.version})</h2>
              <pre className="overflow-x-auto rounded-lg border border-border text-xs leading-5">
                {diff.map((l, i) => l === null
                  ? <div key={i} className="bg-muted/40 px-3 text-muted-foreground">⋯</div>
                  : <div key={i} className={l.kind === 'add' ? 'bg-emerald-500/10 px-3 text-emerald-800 dark:text-emerald-300' : l.kind === 'del' ? 'bg-red-500/10 px-3 text-red-800 line-through decoration-red-400/50 dark:text-red-300' : 'px-3 text-muted-foreground'}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '− ' : '  '}{l.text || ' '}</div>)}
              </pre>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <SectionPanel icon={FlaskConical} title="Backtest" text="This version against the active one over the whole cohort: flags added and removed today; precision and recall on the synthetic ground truth, pooled over 13 dates across the past year.">
            {waiting ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Running over the cohort…</p> : !bt ? (
              <form action={backtestRuleDraft}><input type="hidden" name="id" value={rs.id} /><SubmitButton className="btn" pendingText="Queued…"><FlaskConical className="h-4 w-4" />Run backtest</SubmitButton></form>
            ) : (
              <>
                <div className="mb-3 flex gap-2 text-sm"><Badge cls="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">+{bt.added} flags</Badge><Badge cls="bg-red-500/10 text-red-700 dark:text-red-300">−{bt.removed} flags</Badge><span className="text-xs text-muted-foreground">vs {bt.against} · {bt.patients} patients · <Ago date={bt.at} /></span></div>
                <table className="w-full text-xs">
                  <thead><tr className="border-b border-border text-left text-muted-foreground"><th className="py-1 font-medium">Rule</th><th className="py-1 text-right font-medium">Flags</th><th className="py-1 text-right font-medium">Precision</th><th className="py-1 text-right font-medium">Recall</th></tr></thead>
                  <tbody>{[...bt.byRule].sort((a, b) => byRuleId(a.ruleId, b.ruleId)).map((r) => <tr key={r.ruleId} className="border-b border-border/60 last:border-0"><td className="py-1" title={RULE_SHORT[r.ruleId]}>{r.ruleId}</td><td className="py-1 text-right tabular-nums">{r.before} → <span className="font-medium">{r.after}</span></td><td className="py-1 text-right tabular-nums">{pct(r.precisionAfter)} <span className="text-muted-foreground">{delta(r.precisionBefore, r.precisionAfter)}</span></td><td className="py-1 text-right tabular-nums">{pct(r.recallAfter)} <span className="text-muted-foreground">{delta(r.recallBefore, r.recallAfter)}</span></td></tr>)}</tbody>
                </table>
              </>
            )}
          </SectionPanel>

          <SectionPanel icon={ShieldCheck} title="Approval" text="A clinical lead who did not author this version approves it (two-person rule). Approval activates it and re-runs the rules.">
            {rs.status === 'ACTIVE' ? <p className="text-sm">Active since <When date={rs.activatedAt} />{rs.approver ? `, approved by ${rs.approver.name}` : ' (repository default, not yet clinically approved)'}.</p>
              : rs.status === 'RETIRED' ? <p className="text-sm text-muted-foreground">Retired: a newer version is active.</p>
              : rs.status === 'IN_REVIEW' ? (canDecide ? (
                <form action={decideRuleSet} className="space-y-2"><input type="hidden" name="id" value={rs.id} />
                  <textarea name="note" rows={2} className="input text-sm" placeholder="Note for the record (optional)" />
                  <div className="flex gap-2"><SubmitButton className="btn btn-primary" name="decision" value="approve" pendingText="Activating…"><CheckCircle2 className="h-4 w-4" />Approve and activate</SubmitButton><SubmitButton className="btn" name="decision" value="return" pendingText="Returning…"><Undo2 className="h-4 w-4" />Return</SubmitButton></div>
                </form>
              ) : <p className="text-sm text-muted-foreground">Waiting for a clinical lead{rs.authorId === user.id ? ' other than you' : ''}.</p>)
              : (editable && bt ? <form action={submitRuleDraft}><input type="hidden" name="id" value={rs.id} /><SubmitButton className="btn btn-primary" pendingText="Submitting…"><Send className="h-4 w-4" />Submit for approval</SubmitButton></form> : <p className="text-sm text-muted-foreground">{rs.status === 'REJECTED' ? `Returned${rs.reviewNote ? `: “${rs.reviewNote}”` : ''}. Edit and save to backtest again.` : 'Save and backtest before submitting.'}</p>)}
          </SectionPanel>

          <section className="panel p-4">
            <h2 className="mb-2 font-semibold">History</h2>
            <ul className="space-y-1.5 text-xs">{audit.map((a) => <li key={a.id} className="flex justify-between gap-2"><span><span className="font-medium">{a.action.replace('ruleset.', '')}</span> · {a.actor?.name ?? 'system'}</span><Ago date={a.at} /></li>)}</ul>
          </section>
        </aside>
      </div>
    </>
  );
}
