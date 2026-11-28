import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
process.env.ERENA_APP_URL = 'https://erena.fyi';

const { readChatStream } = await import('@/lib/llm');
const { Citations } = await import('@/lib/citations');
const { urlsToRefs, toolSpecs } = await import('@/lib/warsay/tools');
const { finishAnswer, aboutLine } = await import('@/lib/warsay/agent');
const { activePath, pathTo } = await import('@/lib/warsay/conversations');

const sse = (chunks: unknown[]) => new ReadableStream<Uint8Array>({
  start(c) {
    const e = new TextEncoder();
    // Split mid-line on purpose: events arrive in arbitrary pieces.
    const text = chunks.map((x) => `data: ${JSON.stringify(x)}\n\n`).join('') + 'data: [DONE]\n\n';
    for (let i = 0; i < text.length; i += 37) c.enqueue(e.encode(text.slice(i, i + 37)));
    c.close();
  },
});

describe('a streamed model turn', () => {
  it('passes the words on as they arrive and keeps the usage', async () => {
    const seen: string[] = [];
    const r = await readChatStream(sse([{ choices: [{ delta: { content: 'Eritrea ' } }] }, { choices: [{ delta: { content: 'is sovereign.' } }] }, { choices: [], usage: { prompt_tokens: 120, completion_tokens: 4 } }]), (t) => seen.push(t));
    expect(seen.join('')).toBe('Eritrea is sovereign.');
    expect(r).toMatchObject({ content: 'Eritrea is sovereign.', toolCalls: [], usage: { prompt_tokens: 120, completion_tokens: 4 } });
  });
  it('assembles tool calls sent in pieces', async () => {
    const r = await readChatStream(sse([
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'search_', arguments: '{"que' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'posts', arguments: 'ry":"Assab"}' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 1, id: 'call_2', function: { name: 'whats_needed', arguments: '{}' } }] } }] },
    ]), () => {});
    expect(r.toolCalls).toEqual([
      { id: 'call_1', type: 'function', function: { name: 'search_posts', arguments: '{"query":"Assab"}' } },
      { id: 'call_2', type: 'function', function: { name: 'whats_needed', arguments: '{}' } },
    ]);
  });
  it("reports the proxy's error body instead of a stream", async () => {
    const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('{"error":{"message":"model overloaded"}}')); c.close(); } });
    expect((await readChatStream(body, () => {})).error).toBe('model overloaded');
  });
});

describe('links in a conversation', () => {
  it('reach the model as refs, labelled by site, and come back as the same links', () => {
    const cites = new Citations();
    const tool = urlsToRefs('- [abc12] Firstpost: claim — original: https://www.firstpost.com/x, erena: https://erena.fyi/items/abc12', cites);
    expect(tool).toBe('- [abc12] Firstpost: claim — original: R1, erena: R2');
    const answer = finishAnswer('Firstpost [reported it](R1); see [the post in erena](R2). Also https://invented.example/page and [this](R9).', cites);
    expect(answer).toBe('Firstpost [reported it](https://www.firstpost.com/x); see [the post in erena](https://erena.fyi/items/abc12). Also and this.');
  });
  it('keep their refs from one turn to the next', () => {
    const a = new Citations();
    a.ref('https://a.example/1', 'a.example');
    a.ref('https://b.example/2', 'b.example');
    const b = Citations.from(a.entries());
    expect(b.ref('https://b.example/2')).toBe('R2');
    expect(b.ref('https://c.example/3')).toBe('R3');
    expect(b.toRefs('[earlier](https://a.example/1)')).toBe('[earlier](R1)');
  });
});

describe('the thread shown', () => {
  const at = (s: number) => new Date(Date.UTC(2026, 10, 17, 12, 0, s));
  const msgs = [
    { id: 'u1', parentId: null, createdAt: at(1) },
    { id: 'a1', parentId: 'u1', createdAt: at(2) },
    { id: 'u2', parentId: 'a1', createdAt: at(3) },
    { id: 'a2', parentId: 'u2', createdAt: at(4) },
    { id: 'u2b', parentId: 'a1', createdAt: at(5) }, // the second message, edited
    { id: 'a2b', parentId: 'u2b', createdAt: at(6) },
    { id: 'a2c', parentId: 'u2b', createdAt: at(7) }, // regenerated
  ];
  it('follows the newest version at every turn', () => {
    expect(activePath(msgs).map((m) => m.id)).toEqual(['u1', 'a1', 'u2b', 'a2c']);
  });
  it('gives the history up to a message for the model', () => {
    expect(pathTo(msgs, 'u2').map((m) => m.id)).toEqual(['u1', 'a1', 'u2']);
  });
});

describe('the tools', () => {
  it('offer erena reads, the web and proposals, but never a write the member has not confirmed', () => {
    const names = toolSpecs().map((t) => t.function.name);
    expect(names).toEqual(expect.arrayContaining(['search_posts', 'get_post', 'get_narrative', 'get_brief', 'search_evidence', 'whats_needed', 'search_web', 'read_web_page', 'propose_action']));
    expect(names).not.toContain('submit_article');
    expect(names).not.toContain('record_publication');
  });
  it('know what a chat opened from a page is about', () => {
    expect(aboutLine({ kind: 'item', id: 'abc12', label: 'Claim about Assab' })).toContain('read it with get_post first');
  });
});
