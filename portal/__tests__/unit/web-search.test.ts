import { afterEach, describe, expect, it, vi } from 'vitest';

const usage: unknown[] = [];
vi.mock('@/lib/prisma', () => ({ prisma: { llmUsage: { create: (q: unknown) => { usage.push(q); return Promise.resolve(); } } } }));
process.env.ERENA_COLLECTOR_URL = 'http://collector';

const { webSearch } = await import('@/lib/retrieval');

type Call = { url: string; body: Record<string, unknown> };
function stubFetch(tavily: (body: Record<string, unknown>) => Response) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.startsWith('https://api.tavily.com')) return tavily(body);
    return Response.json({ items: [{ url: `https://searx.example/${body.params.categories}`, title: 'From SearXNG', text: 'snippet' }] });
  });
  return calls;
}

afterEach(() => { vi.unstubAllGlobals(); usage.length = 0; delete process.env.ERENA_TAVILY_API_KEY; delete process.env.ERENA_SEARCH_PROVIDER; });

describe('web search for the agents', () => {
  it('asks Tavily first, one result per site, and meters the call', async () => {
    process.env.ERENA_TAVILY_API_KEY = 'tvly-test';
    const calls = stubFetch(() => Response.json({ results: [
      { url: 'https://www.bbc.com/a', title: 'BBC', content: 'Clashes near Badme', published_date: '2026-11-16' },
      { url: 'https://bbc.com/b', title: 'BBC again', content: 'same site' },
      { url: 'https://reuters.com/c', title: 'Reuters', content: 'Fighting reported' },
    ] }));
    const r = await webSearch('Ethiopia Eritrea clashes near Badme', { days: 60, exclude: [] });
    expect(r.map((x) => x.url)).toEqual(['https://www.bbc.com/a', 'https://reuters.com/c']);
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toMatchObject({ query: 'Ethiopia Eritrea clashes near Badme', search_depth: 'basic', time_range: 'year' });
    expect(usage).toHaveLength(1);
  });
  it('falls back to SearXNG when Tavily is out of credits or finds nothing', async () => {
    process.env.ERENA_TAVILY_API_KEY = 'tvly-test';
    let calls = stubFetch(() => new Response('{"detail":"usage limit"}', { status: 432 }));
    expect((await webSearch('Assab')).map((x) => x.title)).toEqual(['From SearXNG']); // general and news, one per site
    expect(calls.filter((c) => c.url.startsWith('http://collector'))).toHaveLength(2);
    calls = stubFetch(() => Response.json({ results: [] }));
    expect((await webSearch('Assab')).length).toBeGreaterThan(0);
  });
  it('uses SearXNG only without a key, or when asked to', async () => {
    let calls = stubFetch(() => Response.json({ results: [] }));
    await webSearch('Assab');
    expect(calls.some((c) => c.url.startsWith('https://api.tavily.com'))).toBe(false);
    process.env.ERENA_TAVILY_API_KEY = 'tvly-test';
    process.env.ERENA_SEARCH_PROVIDER = 'searxng';
    calls = stubFetch(() => Response.json({ results: [] }));
    await webSearch('Assab');
    expect(calls.some((c) => c.url.startsWith('https://api.tavily.com'))).toBe(false);
  });
});
