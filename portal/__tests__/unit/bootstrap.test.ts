import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/queue', () => ({ enqueueBootstrap: vi.fn(), enqueueTriage: vi.fn() }));
const { windowsFor, archiveWeeks } = await import('@/lib/pipeline/bootstrap');
const { briefScope, archiveEnd, FRESH_DAYS } = await import('@/lib/pipeline/brief');

const since = new Date('2026-10-07T00:00:00Z');
const until = new Date('2026-11-06T09:00:00Z');

describe('bootstrap windows', () => {
  it('reads Google News and GDELT week by week, covering the whole window', () => {
    const w = windowsFor({ kind: 'gdelt', url: '' }, since, until);
    expect(w).toHaveLength(5);
    expect(w[0].until).toEqual(until);
    expect(w.at(-1)!.since).toEqual(since);
    for (let i = 1; i < w.length; i++) expect(w[i].until).toEqual(w[i - 1].since);
    expect(windowsFor({ kind: 'rss', url: 'https://news.google.com/rss/search?q=Eritrea' }, since, until)).toHaveLength(5);
  });
  it('asks other sources once', () => {
    expect(windowsFor({ kind: 'rss', url: 'https://shabait.com/feed/' }, since, until)).toEqual([{ since, until }]);
    expect(windowsFor({ kind: 'searxng', url: '' }, since, until)).toHaveLength(1);
  });
  it('builds archive digests for whole past weeks inside the window', () => {
    const ends = archiveWeeks(since, until).map((d) => d.toISOString());
    expect(ends[0]).toBe('2026-11-05T23:59:59.999Z'); // ends with the last full day
    expect(ends).toEqual(['2026-11-05T23:59:59.999Z', '2026-10-29T23:59:59.999Z', '2026-10-22T23:59:59.999Z', '2026-10-15T23:59:59.999Z']);
  });
});

describe('brief scope', () => {
  const start = new Date('2026-11-05T05:30:00Z');
  const end = new Date('2026-11-06T05:30:00Z');
  it('a live brief takes posts new to erena that were said recently', () => {
    const w = briefScope(start, end, false) as { triagedAt: { gte: Date }; occurredAt: { gte: Date } };
    expect(w.triagedAt.gte).toEqual(start);
    expect(w.occurredAt.gte).toEqual(new Date(start.getTime() - FRESH_DAYS * 86_400_000));
  });
  it('an archive digest takes posts said in its period', () => {
    expect(briefScope(start, end, true)).toEqual({ status: 'TRIAGED', reviewStatus: { not: 'REJECTED' }, occurredAt: { gte: start, lte: end } });
  });
  it('an archive period ends with its date', () => expect(archiveEnd(new Date('2026-10-29T00:00:00Z')).toISOString()).toBe('2026-10-29T23:59:59.999Z'));
});
