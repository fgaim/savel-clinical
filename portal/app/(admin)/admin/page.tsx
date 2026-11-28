import Link from 'next/link';
import { Users, Database, Gauge, FlaskConical, SlidersHorizontal, ScrollText, HeartHandshake, ShieldCheck } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { globalSpend } from '@/lib/spend';
import { getSetting } from '@/lib/settings';
import { PageHeader, Stat, timeAgo } from '@/components/ui';
import { Ago } from '@/components/when';

export default async function AdminDashboard() {
  const [users, mfa, sources, failing, lastEval, spend, members, audit] = await Promise.all([
    prisma.user.count({ where: { status: 'ACTIVE' } }),
    prisma.user.count({ where: { status: 'ACTIVE', mfaEnabled: true } }),
    prisma.source.count({ where: { enabled: true } }),
    prisma.source.count({ where: { enabled: true, consecutiveFailures: { gt: 0 } } }),
    prisma.evalRun.findFirst({ orderBy: { createdAt: 'desc' } }),
    globalSpend(),
    prisma.communityMember.count(),
    prisma.auditLog.findMany({ orderBy: { at: 'desc' }, take: 8, include: { actor: { select: { email: true } } } }),
  ]);
  const communityOn = await getSetting<boolean>('community.enabled');
  const cards = [
    { href: '/admin/config', icon: SlidersHorizontal, title: 'Configuration', text: 'Models, publishing rules, evidence archiving, email and schedules.' },
    { href: '/admin/sources', icon: Database, title: 'Sources', text: 'What erena collects, how often, and source health.' },
    { href: '/admin/users', icon: Users, title: 'Users', text: 'Invite people, set roles, reset passwords and two-factor.' },
    ...(communityOn ? [{ href: '/admin/community', icon: HeartHandshake, title: 'Community sign-ups', text: 'Approve or remove people who join the opt-in directory.' }] : []),
    { href: '/admin/eval', icon: FlaskConical, title: 'Evaluation', text: 'Check triage quality and the release gates after any change.' },
    { href: '/admin/audit', icon: ScrollText, title: 'Audit log', text: 'Every decision and change, with who and when.' },
  ];
  return (
    <>
      <PageHeader title="Admin dashboard" subtitle="Run the platform: configuration, people, sources and quality." icon={ShieldCheck} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Active users" value={users} hint={`${mfa} with two-factor`} href="/admin/users" icon={Users} />
        <Stat label="Sources" value={sources} hint={failing ? `${failing} failing` : 'all healthy'} tone={failing ? 'text-destructive' : undefined} href="/admin/sources" icon={Database} />
        <Stat label="LLM spend" value={spend ? `$${spend.spend.toFixed(2)}` : 'n/a'} hint={spend?.maxBudget ? `of $${spend.maxBudget} budget` : undefined} href="/admin/spend" icon={Gauge} />
        <Stat label="Triage accuracy" value={lastEval ? `${Math.round((lastEval.correct / Math.max(1, lastEval.total)) * 100)}%` : '–'} hint={lastEval ? `${lastEval.gatesPassed ? 'gates pass' : 'gates FAIL'} · ${timeAgo(lastEval.createdAt)}` : 'not run yet'} href="/admin/eval" icon={FlaskConical} />
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <section className="grid gap-3 sm:grid-cols-2 lg:col-span-2">
          {cards.map((c) => (
            <Link key={c.href} href={c.href} className="panel group flex gap-3 p-4 transition-colors hover:border-primary/40">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><c.icon className="h-4 w-4" /></span>
              <span><span className="font-medium group-hover:text-primary">{c.title}</span><span className="mt-0.5 block text-sm text-muted-foreground">{c.text}</span></span>
            </Link>
          ))}
        </section>
        <section className="panel p-4">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Recent activity</h2><Link className="text-xs text-muted-foreground hover:text-foreground" href="/admin/audit">All</Link></div>
          <ul className="space-y-2 text-sm">
            {audit.map((a) => <li key={a.id} className="flex justify-between gap-2"><span className="truncate"><span className="font-medium">{a.action}</span> <span className="text-muted-foreground">· {a.actor?.email ?? 'system'}</span></span><span className="shrink-0 text-xs text-muted-foreground"><Ago date={a.at} /></span></li>)}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">{members} community directory entries.</p>
        </section>
      </div>
    </>
  );
}
