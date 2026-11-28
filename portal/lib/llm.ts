/**
 * Model-agnostic LLM client. All calls route through LMGuard (LiteLLM proxy) for usage
 * tracking, spend caps, caching, and swappability between commercial and local models.
 * Every call logs promptKey, promptVersion, inputRef, latency (ms), and cost (USD).
 */
import { z } from 'zod';
import { config } from '@/lib/config';
import { createLogger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';

const log = createLogger('llm');

export class LLMError extends Error {}
export class LLMUnavailable extends LLMError {}

type Message = { role: 'system' | 'user' | 'assistant'; content: string };

export type LlmCallMeta = {
  agent: string;
  promptKey?: string;
  promptVersion?: string;
  inputRef?: string;
  model?: string;
  maxTokens?: number;
  json?: boolean;
  fresh?: boolean;
};

const FALLBACK_STATUS = new Set([429, 500, 502, 503, 504]);

function modelChain(preferred?: string, task: 'primary' | 'writer' = 'primary'): string[] {
  const list = [
    preferred,
    task === 'writer' ? config.llm.writerModel() : config.llm.primaryModel(),
    config.llm.fallbackModel(),
  ].filter((m): m is string => Boolean(m));
  return [...new Set(list)];
}

async function chat(chain: string[], messages: Message[], meta: LlmCallMeta): Promise<{ content: string; model: string; ms: number; costUsd: number }> {
  if (!config.llm.enabled()) throw new LLMUnavailable('CLINICAL_LLM_ENABLED is false');
  let lastErr = '';
  let rejected = false;
  for (const m of chain) {
    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(`${config.llm.apiUrl()}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.llm.apiKey()}`,
        },
        body: JSON.stringify({
          model: m,
          messages,
          max_tokens: meta.maxTokens ?? 4096,
          temperature: 0.2,
          user: `clinical:${meta.agent}`,
          ...(meta.json ? { response_format: { type: 'json_object' } } : {}),
          ...(meta.fresh ? { cache: { 'no-cache': true } } : {}),
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch (e) {
      lastErr = `${m}: ${(e as Error).message}`;
      log.warn({ model: m, agent: meta.agent, err: lastErr }, 'LLM request failed; trying fallback');
      continue;
    }

    if (!res.ok) {
      const body = await res.text();
      lastErr = `${m}: HTTP ${res.status} ${body.slice(0, 300)}`;
      if (res.status === 400 && /budget/i.test(body)) throw new LLMUnavailable(`LLM budget exhausted: ${body.slice(0, 200)}`);
      log.warn({ model: m, agent: meta.agent, status: res.status }, 'LLM error');
      if (!FALLBACK_STATUS.has(res.status)) { rejected = true; break; }
      continue;
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = data.choices?.[0];
    if (choice?.finish_reason === 'length') {
      lastErr = `${m}: output truncated at max_tokens`;
      rejected = true;
      continue;
    }

    const content = choice?.message?.content ?? '';
    const ms = Date.now() - started;
    const costUsd = Number(res.headers.get('x-litellm-response-cost') ?? 0) || 0;
    log.info({ model: m, agent: meta.agent, promptKey: meta.promptKey, ms, costUsd }, 'LLM call');

    prisma.llmUsage.create({
      data: {
        agent: meta.agent,
        model: m,
        promptKey: meta.promptKey ?? null,
        promptVersion: meta.promptVersion ?? null,
        inputRef: meta.inputRef ?? null,
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
        costUsd,
        ms,
      },
    }).catch(() => {});

    return { content, model: m, ms, costUsd };
  }
  throw new (rejected ? LLMError : LLMUnavailable)(`all models failed: ${lastErr}`);
}

export async function writeText(
  system: string,
  user: string,
  meta: Omit<LlmCallMeta, 'json'> & { task?: 'primary' | 'writer' },
) {
  const res = await chat(
    modelChain(meta.model, meta.task ?? 'writer'),
    [{ role: 'system', content: system }, { role: 'user', content: user }],
    { ...meta, json: false },
  );
  return { text: res.content.trim(), model: res.model, ms: res.ms, costUsd: res.costUsd };
}

export async function parseJson<T extends z.ZodType>(
  system: string,
  user: string,
  schema: T,
  meta: Omit<LlmCallMeta, 'json'>,
): Promise<{ data: z.infer<T>; model: string; ms: number; costUsd: number }> {
  const chain = modelChain(meta.model, 'primary');
  const instruction = `\n\nRespond with only a valid JSON object matching this JSON Schema, no prose and no code fences:\n${JSON.stringify(z.toJSONSchema(schema))}`;
  const messages: Message[] = [{ role: 'system', content: system }, { role: 'user', content: user + instruction }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await chat(chain, messages, { ...meta, json: true });
    const text = res.content.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    try {
      const parsed = schema.safeParse(JSON.parse(text));
      if (parsed.success) return { data: parsed.data, model: res.model, ms: res.ms, costUsd: res.costUsd };
      if (attempt) throw new LLMError(`invalid JSON after retry: ${parsed.error.message.slice(0, 500)}`);
      messages.push(
        { role: 'assistant', content: res.content },
        { role: 'user', content: `That did not validate: ${parsed.error.message.slice(0, 1200)}\nReturn the corrected JSON only.` },
      );
    } catch (e) {
      if (e instanceof LLMError) throw e;
      if (attempt) throw new LLMError(`unparseable JSON after retry: ${(e as Error).message}`);
      messages.push(
        { role: 'assistant', content: res.content },
        { role: 'user', content: 'That was not valid JSON. Return the JSON object only.' },
      );
    }
  }
  throw new LLMError('unreachable');
}
