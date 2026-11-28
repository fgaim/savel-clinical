/** LLM spend: the proxy's global total and budget, plus our own per-stage metering. */
import { config } from '@/lib/config';
import { prisma } from '@/lib/prisma';

export async function globalSpend(): Promise<{ spend: number; maxBudget: number | null } | null> {
  try {
    const base = config.llm.apiUrl().replace(/\/v1\/?$/, '');
    const res = await fetch(`${base}/global/spend`, { headers: { Authorization: `Bearer ${config.llm.adminKey()}` }, signal: AbortSignal.timeout(5000), cache: 'no-store' });
    if (!res.ok) return null;
    const d = (await res.json()) as { spend: number; max_budget: number | null };
    return { spend: d.spend, maxBudget: d.max_budget };
  } catch {
    return null;
  }
}

export async function usageSince(days: number) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [byAgent, byModel, daily] = await Promise.all([
    prisma.llmUsage.groupBy({ by: ['agent'], where: { at: { gte: since } }, _sum: { costUsd: true, inputTokens: true, outputTokens: true }, _count: true, orderBy: { _sum: { costUsd: 'desc' } } }),
    prisma.llmUsage.groupBy({ by: ['model'], where: { at: { gte: since } }, _sum: { costUsd: true }, _count: true, orderBy: { _sum: { costUsd: 'desc' } } }),
    prisma.$queryRaw<{ day: string; cost: number; calls: number }[]>`
      SELECT to_char(date_trunc('day', at), 'YYYY-MM-DD') AS day, sum("costUsd")::float AS cost, count(*)::int AS calls
      FROM "LlmUsage" WHERE at >= ${since} GROUP BY 1 ORDER BY 1`,
  ]);
  return { byAgent, byModel, daily };
}

/** Models LMGuard serves (for the model pickers). */
export async function availableModels(): Promise<string[]> {
  try {
    const base = config.llm.apiUrl().replace(/\/v1\/?$/, '');
    const res = await fetch(`${base}/v1/models`, { headers: { Authorization: `Bearer ${config.llm.adminKey()}` }, signal: AbortSignal.timeout(5000), cache: 'no-store' });
    if (!res.ok) return [];
    return ((await res.json()) as { data: { id: string }[] }).data.map((m) => m.id).sort();
  } catch {
    return [];
  }
}

let prices: { at: number; byModel: Map<string, { input: number; output: number }> } | null = null;

/**
 * What LMGuard charges per token for each model (its /model/info), cached for ten minutes. For
 * streamed calls, whose cost header is not known when the stream starts (lib/llm.ts streamChat).
 */
export async function modelPrice(model: string): Promise<{ input: number; output: number } | null> {
  if (!prices || Date.now() - prices.at > 10 * 60_000) {
    try {
      const base = config.llm.apiUrl().replace(/\/v1\/?$/, '');
      const res = await fetch(`${base}/model/info`, { headers: { Authorization: `Bearer ${config.llm.adminKey()}` }, signal: AbortSignal.timeout(5000), cache: 'no-store' });
      const d = res.ok ? ((await res.json()) as { data?: { model_name: string; model_info?: { input_cost_per_token?: number; output_cost_per_token?: number } }[] }) : { data: [] };
      prices = { at: Date.now(), byModel: new Map((d.data ?? []).map((m) => [m.model_name, { input: m.model_info?.input_cost_per_token ?? 0, output: m.model_info?.output_cost_per_token ?? 0 }])) };
    } catch {
      return prices?.byModel.get(model) ?? null;
    }
  }
  return prices.byModel.get(model) ?? null;
}
