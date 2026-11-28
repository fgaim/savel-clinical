import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { clusterPairs, hashtags, hashtagBurstEdges } = await import('@/lib/pipeline/network');

describe('hashtag bursts (E159)', () => {
  const h = 3_600_000;
  it('reads hashtags in any script, lower-cased, not inside words or URLs', () => {
    expect(hashtags('Take #Assab now #ASSAB #ኣሰብ, see https://x.com/a#frag and mail#tag')).toEqual(['assab', 'ኣሰብ']);
  });
  it('links three accounts using an uncommon tag within the window', () => {
    const posts = [
      { id: '1', acct: 'x:a', at: 0, tags: ['takeassab'] },
      { id: '2', acct: 'x:b', at: 1 * h, tags: ['takeassab'] },
      { id: '3', acct: 'x:c', at: 2 * h, tags: ['takeassab'] },
      ...Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, acct: `x:n${i}`, at: i * h, tags: ['eritrea'] })),
    ];
    const e = hashtagBurstEdges(posts);
    expect(e.map((x) => `${x.a}-${x.b}`)).toEqual(['x:a-x:b', 'x:b-x:c']);
    expect(e.every((x) => x.kind === 'hashtag_burst' && x.hashtag === 'takeassab')).toBe(true);
    // #eritrea is on most posts: the conversation itself, not a burst.
    expect(e.some((x) => x.hashtag === 'eritrea')).toBe(false);
  });
  it('ignores a tag spread over more than the window, or used by fewer than three accounts', () => {
    const spread = [{ id: '1', acct: 'x:a', at: 0, tags: ['t'] }, { id: '2', acct: 'x:b', at: 5 * h, tags: ['t'] }, { id: '3', acct: 'x:c', at: 12 * h, tags: ['t'] }];
    const two = [{ id: '1', acct: 'x:a', at: 0, tags: ['t'] }, { id: '2', acct: 'x:a', at: h, tags: ['t'] }, { id: '3', acct: 'x:b', at: 2 * h, tags: ['t'] }];
    const filler = Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, acct: `x:n${i}`, at: 0, tags: [] as string[] }));
    expect(hashtagBurstEdges([...spread, ...filler])).toEqual([]);
    expect(hashtagBurstEdges([...two, ...filler])).toEqual([]);
  });
});

describe('clusterPairs', () => {
  it('joins transitive pairs and keeps clusters of three or more', () => {
    const c = clusterPairs([{ a: 'x:a', b: 'x:b' }, { a: 'x:b', b: 'x:c' }, { a: 'x:d', b: 'x:e' }]);
    expect(c).toEqual([['x:a', 'x:b', 'x:c']]);
  });
  it('returns nothing for isolated pairs', () => expect(clusterPairs([{ a: 'x:a', b: 'x:b' }])).toEqual([]));
});
