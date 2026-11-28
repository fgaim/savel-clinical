import { Cpu, Gauge } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader, SectionPanel, Stat } from '@/components/ui';

export default async function AdminSpendPage() {
  await requireAuth('ADMIN');

  const [usage, byModel] = await Promise.all([
    prisma.llmUsage.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.llmUsage.groupBy({
      by: ['model', 'agent'],
      _count: true,
      _sum: { costUsd: true, inputTokens: true, outputTokens: true },
      _avg: { ms: true },
    }),
  ]);

  const totalCost = usage.reduce((s, u) => s + u.costUsd, 0);
  const totalIn = usage.reduce((s, u) => s + u.inputTokens, 0);
  const totalOut = usage.reduce((s, u) => s + u.outputTokens, 0);
  const avgMs = usage.length ? Math.round(usage.reduce((s, u) => s + u.ms, 0) / usage.length) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: 'Admin', href: '/admin' }, { label: 'LLM Spend' }]}
        title="LLM Spend & Latency Metering"
        subtitle="All LLM requests route through LMGuard (LiteLLM proxy) with per-call token, latency, prompt-version, and cost tracking."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Recorded Spend" value={`$${totalCost.toFixed(4)}`} icon={Gauge} hint="Across recent calls" />
        <Stat label="Total Calls" value={usage.length} icon={Cpu} hint="Latest 50 logged" />
        <Stat label="Avg Latency" value={`${avgMs} ms`} icon={Cpu} hint="End-to-end LMGuard" />
        <Stat label="Tokens (In / Out)" value={`${(totalIn / 1000).toFixed(1)}k / ${(totalOut / 1000).toFixed(1)}k`} icon={Gauge} />
      </div>

      <SectionPanel icon={Gauge} title="Breakdown by Model & Agent">
        {byModel.length === 0 ? (
          <p className="text-sm text-muted-foreground">No live LMGuard calls recorded yet. Trigger a flag explanation, pre-visit summary, or Evidence Q&A query to populate metering.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Model</th>
                  <th className="py-2 pr-3">Agent</th>
                  <th className="py-2 pr-3">Calls</th>
                  <th className="py-2 pr-3">Tokens (in/out)</th>
                  <th className="py-2 pr-3">Avg Latency</th>
                  <th className="py-2 text-right">Cost USD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {byModel.map((r, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-3 font-semibold">{r.model}</td>
                    <td className="py-2 pr-3">{r.agent}</td>
                    <td className="py-2 pr-3">{r._count}</td>
                    <td className="py-2 pr-3">{r._sum.inputTokens ?? 0} / {r._sum.outputTokens ?? 0}</td>
                    <td className="py-2 pr-3">{Math.round(r._avg.ms ?? 0)} ms</td>
                    <td className="py-2 text-right">${(r._sum.costUsd ?? 0).toFixed(5)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionPanel>
    </div>
  );
}
