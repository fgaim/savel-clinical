import Link from 'next/link';
import { Activity, Cpu, FlaskConical, MessageSquareText, ScrollText, ShieldCheck, SlidersHorizontal, Users } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { Badge, PageHeader, SectionPanel, Stat } from '@/components/ui';
import { loadRuleset } from '@/clinical/config-loader';

export default async function AdminDashboardPage() {
  await requireAuth('ADMIN');
  const rs = loadRuleset();

  const [userCount, patientCount, openRed, openAmber, auditCount, llmAgg, latestEval] = await Promise.all([
    prisma.user.count(),
    prisma.patient.count(),
    prisma.clinicalFlag.count({ where: { status: 'OPEN', severity: 'RED' } }),
    prisma.clinicalFlag.count({ where: { status: 'OPEN', severity: 'AMBER' } }),
    prisma.auditLog.count(),
    prisma.llmUsage.aggregate({ _sum: { costUsd: true, inputTokens: true, outputTokens: true }, _count: true }),
    prisma.evalRun.findFirst({ orderBy: { createdAt: 'desc' } }),
  ]);

  const sections = [
    { href: '/admin/users', icon: Users, title: 'Users & Roles', desc: `${userCount} accounts (Clinician / Admin RBAC)` },
    { href: '/admin/spend', icon: Cpu, title: 'LLM Spend & Metering', desc: `${llmAgg._count} calls · $${(llmAgg._sum.costUsd ?? 0).toFixed(4)} USD via LMGuard` },
    { href: '/admin/prompts', icon: MessageSquareText, title: 'Prompts & Guardrails', desc: 'Versioned clinical templates with code-locked safety rules' },
    { href: '/admin/jobs', icon: Activity, title: 'Background Jobs', desc: 'BullMQ queues (rules evaluation, note extraction, eval)' },
    { href: '/admin/audit', icon: ScrollText, title: 'Audit Log', desc: `${auditCount} append-only governance entries` },
    { href: '/admin/config', icon: SlidersHorizontal, title: 'Configuration', desc: `Ruleset ${rs.ruleset.version}, LMGuard & sidecar status` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Area"
        subtitle="Platform operations, user access, prompt governance, LLM spend metering, background jobs, and audit trail."
      >
        <Badge cls="bg-accent/15 text-accent">Platform Operations</Badge>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Active Users" value={userCount} icon={Users} href="/admin/users" hint="Clinicians & Admins" />
        <Stat label="Synthetic Cohort" value={patientCount} icon={ShieldCheck} href="/patients" hint={`${openRed} red · ${openAmber} amber flags`} />
        <Stat label="LMGuard Spend" value={`$${(llmAgg._sum.costUsd ?? 0).toFixed(4)}`} icon={Cpu} href="/admin/spend" hint={`${llmAgg._count} recorded LLM calls`} />
        <Stat
          label="Latest Eval Gate"
          value={latestEval ? (latestEval.passed ? 'PASS' : 'FAIL') : '—'}
          tone={latestEval?.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'}
          icon={FlaskConical}
          href="/eval"
          hint={latestEval ? `Rules ${latestEval.rulesVer}` : 'Not run yet'}
        />
      </div>

      <SectionPanel icon={ShieldCheck} title="Operations Modules">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sections.map((s) => {
            const Icon = s.icon;
            return (
              <Link key={s.href} href={s.href} className="group flex items-start gap-3 rounded-lg border border-border bg-muted/20 p-4 transition-colors hover:border-primary/40 hover:bg-muted/40">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="font-medium group-hover:text-primary">{s.title}</div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{s.desc}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </SectionPanel>
    </div>
  );
}
