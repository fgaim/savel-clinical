import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: { llmUsage: { create: () => Promise.resolve() } } }));
vi.mock('@/lib/settings', () => ({ modelChain: async () => ['a', 'b'] }));
vi.mock('@/lib/config', () => ({ config: { llm: { enabled: () => true, apiUrl: () => 'http://lmguard', apiKey: () => 'k' } } }));
const { writeText, LLMError, LLMUnavailable } = await import('@/lib/llm');

const respond = (...rs: (Response | Error)[]) => {
  const f = vi.fn();
  for (const r of rs) r instanceof Error ? f.mockRejectedValueOnce(r) : f.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', f);
};

afterEach(() => vi.unstubAllGlobals());

describe('LLM error classes', () => {
  it('an unreachable gateway is an outage', async () => {
    respond(new TypeError('fetch failed'), new TypeError('fetch failed'));
    await expect(writeText('s', 'u', 't')).rejects.toBeInstanceOf(LLMUnavailable);
  });
  it('rate limits and 5xx on every model are an outage', async () => {
    respond(new Response('slow down', { status: 429 }), new Response('bad gateway', { status: 502 }));
    await expect(writeText('s', 'u', 't')).rejects.toBeInstanceOf(LLMUnavailable);
  });
  it('a request the model rejects is not an outage', async () => {
    respond(new Response('bad request', { status: 400 }));
    const err = await writeText('s', 'u', 't').catch((e) => e);
    expect(err).toBeInstanceOf(LLMError);
    expect(err).not.toBeInstanceOf(LLMUnavailable);
  });
  it('a truncated answer falls back to the next model', async () => {
    const ok = (finish: string, content: string) => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }], usage: {} }), { status: 200 });
    respond(ok('length', 'ሰላም ሰላም ሰላም'), ok('stop', 'done'));
    await expect(writeText('s', 'u', 't')).resolves.toMatchObject({ text: 'done', model: 'b' });
  });
  it('truncated on every model is an error, not an outage', async () => {
    const cut = () => new Response(JSON.stringify({ choices: [{ message: { content: '…' }, finish_reason: 'length' }] }), { status: 200 });
    respond(cut(), cut());
    const err = await writeText('s', 'u', 't').catch((e) => e);
    expect(err).toBeInstanceOf(LLMError);
    expect(err).not.toBeInstanceOf(LLMUnavailable);
  });
});
