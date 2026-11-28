import { describe as group, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/queue', async () => ({ QUEUES: (await vi.importActual<typeof import('@/lib/queue')>('@/lib/queue')).QUEUES, queue: () => ({}) }));
const { describe, QUEUE_INFO } = await import('@/lib/jobs');
const { QUEUES } = await import('@/lib/queue');

group('background jobs page (erena E164)', () => {
  it('explains every queue in plain words', () => {
    expect(Object.keys(QUEUE_INFO).sort()).toEqual(Object.keys(QUEUES).sort());
  });
  it('says what a job is about and links to it', () => {
    expect(describe('rules', { name: 'patients', data: { patientIds: ['a', 'b'] } })).toEqual({ what: '2 patients', href: '/worklist' });
    expect(describe('rules', { name: 'cohort', data: {} }).what).toBe('Whole cohort');
    expect(describe('summary', { name: 'summary', data: { patientId: 'SYN-RA-0001' } })).toEqual({ what: 'Pre-visit summary', href: '/patients/SYN-RA-0001/summary' });
    expect(describe('scheduler', { name: 'rules', data: {} }).what).toBe('Rules re-evaluation');
  });
});
