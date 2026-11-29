import Link from 'next/link';
import { Users, Gauge, FlaskConical, SlidersHorizontal, ScrollText, ShieldCheck, Database, MessageSquareText, Activity, Scale, BookOpen, CalendarClock, TriangleAlert } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { globalSpend } from '@/lib/spend';
import { getSetting } from '@/lib/settings';
import { jobsOverview } from '@/lib/jobs';
import { roleLabel } from '@/lib/roles';
import { PageHeader, Stat, timeAgo, Badge, ValidationBadge } from '@/components/ui';
import { Ago } from '@/components/when';
import { cohortLagDays } from '@/clinical/data/cohort';

export default async function AdminDashboard() {
  const [byRole, mfa, lastEval, spend, audit, ruleset, kb, kbFailed, patients, lag, jobs, primary] = await Promise.all([
    prisma.user.groupBy({ by: ['role'], where: { status: 'ACTIVE' }, _count: true }),
    prisma.user.count({ where: { status: 'ACTIVE', mfaEnabled: true, role: { not: 'PATIENT' } } }),
    prisma.evalRun.findFirst({ orderBy: { createdAt: 'desc' } }),
    globalSpend(),
    prisma.auditLog.findMany({ orderBy: { at: 'desc' }, take: 10, include: { actor: { select: { email: true, name: true } } } }),
    prisma.ruleSet.findFirst({ where: { status: 'ACTIVE' } }),
    prisma.kbDocument.count({ where: { status: 'READY' } }),
    prisma.kbDocument.count({ where: { status: 'FAILED' } }),
    prisma.patient.count(),
    cohortLagDays(),
    jobsOverview().catch(() => null),
    getSetting<string>('llm.primary'),
  ]);
  const staff = byRole.filter((r) => r.role !== 'PATIENT').reduce((s, r) => s + r._count, 0);
  const failedJobs = jobs?.queues.reduce((s, q) => s + q.failed, 0) ?? 0;
  const m = (lastEval?.metrics ?? {}) as { rules?: { macroPrecision: number; macroRecall: number } };
  const cards = [
    { href: '/admin/config/models', icon: SlidersHorizontal, title: 'Models & features', text: 'Which model does each clinical task, which modules are on, budgets and demo mode.' },
    { href: '/admin/users', icon: Users, title: 'People', text: 'Invite staff, set roles, reset passwords and two-factor. Patients are invited from their record.' },
    { href: '/admin/prompts', icon: MessageSquareText, title: 'Prompts', text: 'Every LLM prompt, its version, and the guardrails locked in code.' },
    { href: '/rules', icon: Scale, title: 'Rules', text: 'Versioned rule sets, backtests and clinical approval (two-person rule).' },
    { href: '/admin/data', icon: Database, title: 'Synthetic data', text: 'Regenerate the cohort, re-anchor it to today, and see what it contains.' },
    { href: '/admin/audit', icon: ScrollText, title: 'Audit log', text: 'Every flag, decision, LLM call and change, with who and when.' },
  ];
  return (
    <>
      <PageHeader title="Admin dashboard" subtitle="Run the platform: people, models, rules, data and quality." icon={ShieldCheck} />
      {lag > 0 && (
        <Link href="/admin/data" className="mb-4 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
          <TriangleAlert className="h-4 w-4 shrink-0" />The synthetic cohort was generated {lag} day{lag === 1 ? '' : 's'} ago. Re-anchor it to today so appointments and time-based flags line up with the calendar.
        </Link>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Staff" value={staff} hint={`${mfa} with two-factor · ${byRole.find((r) => r.role === 'PATIENT')?._count ?? 0} patient accounts`} href="/admin/users" icon={Users} />
        <Stat label="LLM spend" value={spend ? `$${spend.spend.toFixed(2)}` : 'n/a'} hint={spend?.maxBudget ? `of $${spend.maxBudget} per 30 days · ${primary}` : primary} href="/admin/spend" icon={Gauge} />
        <Stat label="Rules" value={ruleset?.version ?? '–'} hint={ruleset?.clinicallyValidated ? 'clinically approved' : 'unvalidated defaults'} tone={ruleset?.clinicallyValidated ? undefined : 'text-amber-700 dark:text-amber-400'} href="/rules" icon={Scale} />
        <Stat label="Rule quality" value={m.rules ? `${Math.round(m.rules.macroRecall * 100)}% recall` : '–'} hint={lastEval && m.rules ? `precision ${Math.round(m.rules.macroPrecision * 100)}% · ${timeAgo(lastEval.createdAt)}` : 'not evaluated yet'} href="/eval" icon={FlaskConical} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Synthetic patients" value={patients.toLocaleString()} hint={lag > 0 ? `${lag} days behind today` : 'anchored to today'} href="/admin/data" icon={Database} />
        <Stat label="Knowledge base" value={kb} hint={kbFailed ? `${kbFailed} failed to ingest` : 'documents ready'} tone={kbFailed ? 'text-destructive' : undefined} href="/knowledge" icon={BookOpen} />
        <Stat label="Background jobs" value={jobs ? jobs.running.length + jobs.waiting.length : '–'} hint={failedJobs ? `${failedJobs} failed` : 'none failed'} tone={failedJobs ? 'text-destructive' : undefined} href="/admin/jobs" icon={Activity} />
        <Stat label="Schedules" value="2" hint="rules nightly · weekly brief" href="/admin/schedules" icon={CalendarClock} />
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <section className="grid gap-3 sm:grid-cols-2 lg:col-span-2">
          {cards.map((c) => (
            <Link key={c.href} href={c.href} className="panel group flex gap-3 p-4 transition-colors hover:border-primary/40">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><c.icon className="h-4 w-4" /></span>
              <span><span className="font-medium group-hover:text-primary">{c.title}</span><span className="mt-0.5 block text-sm text-muted-foreground">{c.text}</span></span>
            </Link>
          ))}
          <div className="panel p-4 sm:col-span-2">
            <h2 className="mb-2 font-semibold">People by role</h2>
            <div className="flex flex-wrap gap-2">{byRole.map((r) => <Badge key={r.role} cls="bg-muted text-foreground">{roleLabel(r.role)} · {r._count}</Badge>)}</div>
            {ruleset && <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">Active rule set {ruleset.version}: <ValidationBadge validated={ruleset.clinicallyValidated} /></div>}
          </div>
        </section>
        <section className="panel p-4">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Recent activity</h2><Link className="text-xs text-muted-foreground hover:text-foreground" href="/admin/audit">All</Link></div>
          <ul className="space-y-2 text-sm">
            {audit.map((a) => <li key={a.id} className="flex justify-between gap-2"><span className="truncate"><span className="font-medium">{a.action}</span> <span className="text-muted-foreground">· {a.actor?.name ?? a.actor?.email ?? 'system'}</span></span><span className="shrink-0 text-xs text-muted-foreground"><Ago date={a.at} /></span></li>)}
          </ul>
        </section>
      </div>
    </>
  );
}
