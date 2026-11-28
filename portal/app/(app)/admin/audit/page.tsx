import { Cpu, ShieldCheck } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { Badge, PageHeader, SectionPanel } from '@/components/ui';

export default async function AdminAuditPage() {
  await requireAuth('ADMIN');

  const [logs, usage] = await Promise.all([
    prisma.auditLog.findMany({
      include: { actor: { select: { name: true, email: true } } },
      orderBy: { at: 'desc' },
      take: 60,
    }),
    prisma.llmUsage.findMany({
      orderBy: { createdAt: 'desc' },
      take: 40,
    }),
  ]);

  const totalCost = usage.reduce((s, u) => s + u.costUsd, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Audit Log' }]}
        title="Audit Log & LLM Metering"
        subtitle="Append-only audit trail of clinician flag actions, evaluations, and model-agnostic LMGuard calls (Section 4.8)."
      />

      <SectionPanel icon={Cpu} title="Recent LMGuard LLM Calls" text={`Last ${usage.length} calls · Total recorded spend: $${totalCost.toFixed(4)} USD`}>
        {usage.length === 0 ? (
          <p className="text-xs text-muted-foreground">No live LLM calls logged yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Agent</th>
                  <th className="py-2 pr-3">Model</th>
                  <th className="py-2 pr-3">Prompt</th>
                  <th className="py-2 pr-3">Tokens</th>
                  <th className="py-2 pr-3">Latency</th>
                  <th className="py-2 text-right">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {usage.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 pr-3">{u.createdAt.toISOString().slice(0, 16).replace('T', ' ')}</td>
                    <td className="py-2 pr-3">{u.agent}</td>
                    <td className="py-2 pr-3">{u.model}</td>
                    <td className="py-2 pr-3 text-muted-foreground">{u.promptKey ? `${u.promptKey}@${u.promptVersion}` : '—'}</td>
                    <td className="py-2 pr-3">{u.inputTokens}/{u.outputTokens}</td>
                    <td className="py-2 pr-3">{u.ms} ms</td>
                    <td className="py-2 text-right">${u.costUsd.toFixed(5)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionPanel>

      <SectionPanel icon={ShieldCheck} title="Append-Only Audit Log" text="Latest 60 recorded platform and clinical review actions.">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">Timestamp (UTC)</th>
                <th className="py-2 pr-3">Actor</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Target</th>
                <th className="py-2">Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3 font-mono whitespace-nowrap">{l.at.toISOString().slice(0, 19).replace('T', ' ')}</td>
                  <td className="py-2 pr-3">{l.actor?.email ?? 'system'}</td>
                  <td className="py-2 pr-3"><Badge cls="bg-secondary text-secondary-foreground font-mono">{l.action}</Badge></td>
                  <td className="py-2 pr-3 font-mono text-muted-foreground">{l.target ?? '—'}</td>
                  <td className="py-2 font-mono text-[11px] text-muted-foreground">{l.payload ? JSON.stringify(l.payload).slice(0, 120) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionPanel>
    </div>
  );
}
