import { requireAuth } from '@/lib/require-auth';
import { globalSpend, usageSince } from '@/lib/spend';
import { PageHeader, Stat } from '@/components/ui';

const usd = (n: number | null | undefined) => `$${(n ?? 0).toFixed((n ?? 0) < 1 ? 4 : 2)}`;

export default async function Spend() {
  await requireAuth('ADMIN');
  const [g, u] = await Promise.all([globalSpend(), usageSince(30)]);
  const used = g?.maxBudget ? Math.min(100, (g.spend / g.maxBudget) * 100) : 0;
  const max = Math.max(0.000001, ...u.daily.map((d) => d.cost));
  return (
    <>
      <PageHeader title="LLM spend" subtitle="LMGuard enforces the budget cap (lmguard/config.yaml). Per-task numbers are metered by Savel Clinical on every call (with prompt version and subject reference)." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Spent (budget window)" value={g ? usd(g.spend) : 'n/a'} />
        <Stat label="Budget" value={g?.maxBudget ? usd(g.maxBudget) : 'none'} />
        <Stat label="Calls · 30 days" value={u.daily.reduce((a, d) => a + d.calls, 0)} />
        <Stat label="Metered · 30 days" value={usd(u.daily.reduce((a, d) => a + d.cost, 0))} />
      </div>
      {g?.maxBudget ? (
        <div className="panel mt-4 p-4">
          <div className="label mb-2">Budget used: {used.toFixed(1)}%</div>
          <div className="h-3 w-full rounded-full bg-[var(--panel-2)]" role="img" aria-label={`Budget used ${used.toFixed(1)} percent`}>
            <div className={`h-3 rounded-full ${used > 80 ? 'bg-[var(--flag-red)]' : 'bg-[var(--color-brand)]'}`} style={{ width: `${Math.max(1, used)}%` }} />
          </div>
        </div>
      ) : null}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="label text-left"><tr className="border-b border-[var(--border)]"><th className="p-3">Stage</th><th className="p-3 text-right">Calls</th><th className="p-3 text-right">Tokens in / out</th><th className="p-3 text-right">Cost</th></tr></thead>
            <tbody>
              {u.byAgent.map((a) => (
                <tr key={a.agent} className="border-b border-[var(--border)] last:border-0">
                  <td className="p-3">{a.agent}</td>
                  <td className="p-3 text-right tabular-nums">{a._count}</td>
                  <td className="p-3 text-right tabular-nums">{(a._sum.inputTokens ?? 0).toLocaleString()} / {(a._sum.outputTokens ?? 0).toLocaleString()}</td>
                  <td className="p-3 text-right tabular-nums">{usd(a._sum.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="space-y-4">
          <div className="panel p-4">
            <div className="label mb-2">Daily cost · 30 days</div>
            <div className="flex h-24 items-end gap-1" role="img" aria-label="Daily LLM cost over 30 days">
              {u.daily.map((d) => <div key={d.day} title={`${d.day}: ${usd(d.cost)} · ${d.calls} calls`} className="flex-1 rounded-sm bg-[var(--color-brand)]" style={{ height: `${Math.max(4, (d.cost / max) * 100)}%` }} />)}
            </div>
          </div>
          <div className="panel p-4 text-sm">
            <div className="label mb-2">By model</div>
            <ul className="space-y-1">
              {u.byModel.map((m) => <li key={m.model} className="flex justify-between"><span>{m.model}</span><span className="tabular-nums">{m._count} calls · {usd(m._sum.costUsd)}</span></li>)}
            </ul>
          </div>
        </section>
      </div>
    </>
  );
}
