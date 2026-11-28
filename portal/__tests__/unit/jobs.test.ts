import { describe as group, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/queue', async () => ({ QUEUES: (await vi.importActual<typeof import('@/lib/queue')>('@/lib/queue')).QUEUES, queue: () => ({}) }));
const { describe, QUEUE_INFO } = await import('@/lib/jobs');
const { QUEUES } = await import('@/lib/queue');

group('background jobs page (E164)', () => {
  it('explains every queue in plain words', () => {
    expect(Object.keys(QUEUE_INFO).sort()).toEqual(Object.keys(QUEUES).sort());
  });
  it('says what a job is about and links to it', () => {
    expect(describe('collect', { name: 'collect', data: { sourceId: 'borkena', manual: true } }, new Map([['borkena', 'Borkena']]))).toEqual({ what: 'Borkena (run by hand)', href: '/admin/sources/borkena' });
    expect(describe('draft', { name: 'draft', data: { itemId: 'abc', kind: 'SHORT_REPLY', auto: true } })).toEqual({ what: 'short reply (agent)', href: '/items/abc' });
    expect(describe('scheduler', { name: 'tick', data: {} }).what).toBe('Collect and triage');
    expect(describe('stance', { name: 'backfill', data: { days: 90 } }).what).toBe('Older posts, last 90 days');
  });
});
