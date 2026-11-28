/**
 * LLM access. Every call goes through LMGuard (LiteLLM proxy) for usage tracking, the
 * budget cap and caching: never call a provider directly (savel-core convention).
 */
import { z } from 'zod';
import { config } from '@/lib/config';
import { createLogger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import { modelChain, type ModelTask } from '@/lib/settings';
import { withinBudget } from '@/lib/budget';
import { modelPrice } from '@/lib/spend';

export type Task = ModelTask;

const log = createLogger('llm');

export class LLMError extends Error {}
/**
 * No model could be reached (network error, rate limit, 5xx, budget): nothing is wrong with the
 * request itself, so callers should wait and retry rather than count it against the input.
 */
export class LLMUnavailable extends LLMError {}

type Message = { role: 'system' | 'user' | 'assistant'; content: string };

/**
 * Governance metadata recorded with every call (spec §4.8): which prompt and version produced
 * it, and what it was about, by reference only (never the clinical text itself).
 */
export type CallMeta = { promptKey?: string; promptVersion?: string; subjectRef?: string };

const FALLBACK_STATUS = new Set([429, 500, 502, 503, 504]);

/** Tries each model in turn (task model, primary, secondary; set in Admin → Configuration). */
async function chat(chain: string[], messages: Message[], opts: { maxTokens?: number; json?: boolean; reasoning?: 'low' | 'medium' | 'high'; agent: string; fresh?: boolean; meta?: CallMeta }) {
  if (!config.llm.enabled()) throw new LLMUnavailable('LLM calls are switched off');
  // The monthly budget (Admin → Configuration → Budget): spent means wait, like an outage.
  if (!(await withinBudget())) throw new LLMUnavailable('monthly AI budget reached');
  let lastErr = '';
  let rejected = false; // a model refused the request itself (not an outage)
  for (const m of chain) {
    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(`${config.llm.apiUrl()}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.llm.apiKey()}` },
        body: JSON.stringify({
          model: m,
          messages,
          max_tokens: opts.maxTokens ?? 8000,
          temperature: 0.2,
          user: `clinical:${opts.agent}`,
          // OpenRouter's reasoning control; LiteLLM forwards extra_body verbatim (reasoning_effort is dropped).
          ...(opts.reasoning ? { extra_body: { reasoning: { effort: opts.reasoning } } } : {}),
          ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
          // LMGuard caches identical requests for a day: a retry after a bad answer must not get it back.
          ...(opts.fresh ? { cache: { 'no-cache': true } } : {}),
        }),
        signal: AbortSignal.timeout(180_000),
      });
    } catch (e) {
      lastErr = `${m}: ${(e as Error).message}`;
      log.warn({ model: m, agent: opts.agent, err: lastErr }, 'LLM request failed; trying fallback');
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      lastErr = `${m}: HTTP ${res.status} ${body.slice(0, 300)}`;
      if (res.status === 400 && /budget/i.test(body)) throw new LLMUnavailable(`LLM budget exhausted: ${body.slice(0, 200)}`);
      log.warn({ model: m, agent: opts.agent, status: res.status }, 'LLM error');
      if (!FALLBACK_STATUS.has(res.status)) { rejected = true; break; }
      continue;
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = data.choices?.[0];
    if (choice?.finish_reason === 'length') {
      // A model that runs away (e.g. looping in a script it handles poorly) should not sink the
      // request while another model can answer it; if every model does, it is not an outage.
      lastErr = `${m}: output truncated at max_tokens`;
      rejected = true;
      log.warn({ model: m, agent: opts.agent, usage: data.usage }, 'LLM output truncated; trying fallback');
      continue;
    }
    const content = choice?.message?.content ?? '';
    const ms = Date.now() - started;
    const cost = Number(res.headers.get('x-litellm-response-cost') ?? 0) || 0;
    log.info({ model: m, agent: opts.agent, ms, cost, usage: data.usage }, 'LLM call');
    // Metering must never break the call it records.
    prisma.llmUsage
      .create({ data: { agent: opts.agent, model: m, inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0, costUsd: cost, ms, ...opts.meta } })
      .catch(() => {});
    return { content, model: m };
  }
  throw new (rejected ? LLMError : LLMUnavailable)(`all models failed: ${lastErr}`);
}

/** Long-form Markdown generation. */
export async function writeText(system: string, user: string, agent: string, task: Task = 'summary', maxTokens = 16000, opts: { fresh?: boolean; meta?: CallMeta } = {}) {
  // Bounded reasoning: unbounded, the model can spend the whole output budget thinking and
  // return nothing (finish_reason "length").
  const { content, model: used } = await chat(await modelChain(task), [{ role: 'system', content: system }, { role: 'user', content: user }], { maxTokens, agent, reasoning: 'medium', fresh: opts.fresh, meta: opts.meta });
  return { text: content.trim(), model: used };
}

/** JSON output validated against a zod schema, with one corrective retry. */
export async function parseJson<T extends z.ZodType>(system: string, user: string, schema: T, agent: string, task: Task = 'extraction', maxTokens = 12000, meta?: CallMeta): Promise<{ data: z.infer<T>; model: string }> {
  const chain = await modelChain(task);
  const instruction = `\n\nRespond with only a JSON object matching this JSON Schema, no prose and no code fences:\n${JSON.stringify(z.toJSONSchema(schema))}`;
  const messages: Message[] = [{ role: 'system', content: system }, { role: 'user', content: user + instruction }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const { content, model: used } = await chat(chain, messages, { maxTokens, json: true, reasoning: 'low', agent, meta });
    const text = content.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    try {
      const parsed = schema.safeParse(JSON.parse(text));
      if (parsed.success) return { data: parsed.data, model: used };
      if (attempt) throw new LLMError(`invalid JSON after retry: ${parsed.error.message.slice(0, 500)}`);
      messages.push({ role: 'assistant', content }, { role: 'user', content: `That did not validate: ${parsed.error.message.slice(0, 1500)}\nReturn the corrected JSON only.` });
    } catch (e) {
      if (e instanceof LLMError) throw e;
      if (attempt) throw new LLMError(`unparseable JSON after retry: ${(e as Error).message}`);
      messages.push({ role: 'assistant', content }, { role: 'user', content: 'That was not valid JSON. Return the JSON object only.' });
    }
  }
  throw new LLMError('unreachable');
}

// ------------------------------------------------------------------ streamed chat with tools (E191)

export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type ChatTurn =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string };
export type ToolSpec = { type: 'function'; function: { name: string; description: string; parameters: object } };

/**
 * One streamed model turn for the assistant (erena's Warsay): the words as they arrive (onDelta), or the tools the model
 * wants to call. Tries each model in the chat chain until one answers; once words have reached the
 * reader a failure is not retried on another model (it would repeat them). Metered like every
 * other call: tokens from the stream's usage, priced from LMGuard's model list.
 */
export async function streamChat(messages: ChatTurn[], tools: ToolSpec[], opts: { agent: string; onDelta: (text: string) => void; signal?: AbortSignal; maxTokens?: number; meta?: CallMeta }): Promise<{ content: string; toolCalls: ToolCall[]; model: string }> {
  if (!config.llm.enabled()) throw new LLMUnavailable('LLM calls are switched off');
  if (!(await withinBudget())) throw new LLMUnavailable('monthly AI budget reached');
  let lastErr = '';
  for (const m of await modelChain('chat')) {
    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(`${config.llm.apiUrl()}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.llm.apiKey()}` },
        body: JSON.stringify({
          model: m, messages, max_tokens: opts.maxTokens ?? 8000, temperature: 0.3, user: `clinical:${opts.agent}`,
          stream: true, stream_options: { include_usage: true },
          ...(tools.length ? { tools } : {}),
          extra_body: { reasoning: { effort: 'low' } },
          cache: { 'no-cache': true }, // a conversation is never asked twice the same way on purpose
        }),
        signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(180_000)]) : AbortSignal.timeout(180_000),
      });
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      lastErr = `${m}: ${(e as Error).message}`;
      continue;
    }
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => '');
      lastErr = `${m}: HTTP ${res.status} ${body.slice(0, 300)}`;
      if (res.status === 400 && /budget/i.test(body)) throw new LLMUnavailable(`LLM budget exhausted: ${body.slice(0, 200)}`);
      log.warn({ model: m, agent: opts.agent, status: res.status }, 'chat stream error; trying fallback');
      continue;
    }
    const parsed = await readChatStream(res.body, opts.onDelta);
    if (parsed.error && !parsed.content) { lastErr = `${m}: ${parsed.error}`; continue; }
    const price = await modelPrice(m);
    const cost = price && parsed.usage ? parsed.usage.prompt_tokens * price.input + parsed.usage.completion_tokens * price.output : 0;
    prisma.llmUsage
      .create({ data: { agent: opts.agent, model: m, inputTokens: parsed.usage?.prompt_tokens ?? 0, outputTokens: parsed.usage?.completion_tokens ?? 0, costUsd: cost, ms: Date.now() - started, ...opts.meta } })
      .catch(() => {});
    return { content: parsed.content, toolCalls: parsed.toolCalls, model: m };
  }
  throw new LLMUnavailable(`all models failed: ${lastErr}`);
}

/** The words, tool calls and usage in an OpenAI-style event stream. Exported for tests. */
export async function readChatStream(body: ReadableStream<Uint8Array>, onDelta: (text: string) => void): Promise<{ content: string; toolCalls: ToolCall[]; usage: { prompt_tokens: number; completion_tokens: number } | null; error?: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const calls = new Map<number, { id: string; name: string; arguments: string }>();
  let buffer = '';
  let content = '';
  let usage: { prompt_tokens: number; completion_tokens: number } | null = null;
  let first = true;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    // LiteLLM answers some provider failures with a JSON error body instead of a stream.
    if (first && buffer.trimStart().startsWith('{')) {
      try { const e = JSON.parse(buffer) as { error?: { message?: string } | string }; if (e.error) return { content: '', toolCalls: [], usage: null, error: typeof e.error === 'string' ? e.error : e.error.message ?? 'error' }; } catch { /* still arriving */ }
    }
    first = false;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const payload = t.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const chunk = JSON.parse(payload) as { choices?: { delta?: { content?: string; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[]; usage?: { prompt_tokens: number; completion_tokens: number } };
        if (chunk.usage) usage = chunk.usage;
        const delta = chunk.choices?.[0]?.delta;
        if (delta?.content) { content += delta.content; onDelta(delta.content); }
        for (const tc of delta?.tool_calls ?? []) {
          const e = calls.get(tc.index) ?? { id: '', name: '', arguments: '' };
          if (tc.id) e.id = tc.id;
          if (tc.function?.name) e.name += tc.function.name;
          if (tc.function?.arguments) e.arguments += tc.function.arguments;
          calls.set(tc.index, e);
        }
      } catch { /* a malformed chunk is skipped */ }
    }
  }
  const toolCalls = [...calls.entries()].sort(([a], [b]) => a - b).filter(([, e]) => e.name).map(([i, e]) => ({ id: e.id || `call_${i}`, type: 'function' as const, function: { name: e.name, arguments: e.arguments || '{}' } }));
  return { content, toolCalls, usage };
}
