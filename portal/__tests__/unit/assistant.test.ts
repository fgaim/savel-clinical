import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
process.env.CLINICAL_APP_URL = 'https://clinical.savel.ai';

const { readChatStream } = await import('@/lib/llm');
const { Citations } = await import('@/lib/citations');
const { urlsToRefs, toolSpecs } = await import('@/lib/assistant/tools');
const { finishAnswer, aboutLine } = await import('@/lib/assistant/agent');
const { activePath, pathTo } = await import('@/lib/assistant/conversations');
const { CLINICAL_TOOLS } = await import('@/clinical/assistant/tools');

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
    const tool = urlsToRefs('- EULAR 2022 passage: https://ard.bmj.com/content/82/1/3, record: /patients/SYN-RA-0001#e-X1', cites);
    expect(tool).toBe('- EULAR 2022 passage: R1, record: R2');
    const answer = finishAnswer('EULAR [recommends review](R1); see [the score](R2). Also https://invented.example/page and [this](R9).', cites);
    expect(answer).toBe('EULAR [recommends review](https://ard.bmj.com/content/82/1/3); see [the score](/patients/SYN-RA-0001#e-X1). Also and this.');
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
  it('are read-only clinical tools: the assistant never changes the record', () => {
    const names = toolSpecs(CLINICAL_TOOLS).map((t) => t.function.name);
    expect(names).toEqual(expect.arrayContaining(['get_patient', 'get_timeline', 'search_notes', 'get_flag', 'search_patients', 'worklist', 'cohort_stats', 'search_evidence']));
    expect(names.some((n) => /^(set|update|delete|create|dismiss|acknowledge)_/.test(n))).toBe(false);
  });
  it('know what a chat opened from a patient or a flag is about', () => {
    expect(aboutLine({ kind: 'patient', id: 'SYN-RA-0042', label: 'SYN-RA-0042 Karin Andersson' })).toContain('read their record with the patient tools first');
    expect(aboutLine({ kind: 'flag', id: 'f1', label: 'R3 Target not reached' })).toContain('read it with get_flag first');
  });
  it('turn in-app data links into citation refs with their labels', () => {
    const c = new Citations();
    const out = urlsToRefs('- [DAS28-CRP 4.1, 2026-09-17](/patients/SYN-RA-0001#e-SYN-RA-0001-OBS-9)', c);
    expect(out).toBe('- DAS28-CRP 4.1, 2026-09-17 (R1)');
    expect(c.entries()[0]).toMatchObject({ url: '/patients/SYN-RA-0001#e-SYN-RA-0001-OBS-9', label: 'DAS28-CRP 4.1, 2026-09-17' });
  });
});
