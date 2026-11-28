import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { urgentFlag, sendPush } = await import('@/lib/push');

describe('push alerts (E158)', () => {
  it('treats incitement, dehumanization and high significance as urgent', () => {
    expect(urgentFlag({ harm: 'INCITEMENT', significance: 3 })).toBe(true);
    expect(urgentFlag({ harm: 'DEHUMANIZATION', significance: 3 })).toBe(true);
    expect(urgentFlag({ harm: 'ABUSE', significance: 7 })).toBe(true);
    expect(urgentFlag({ harm: 'ABUSE', significance: 6 })).toBe(false);
    expect(urgentFlag({ harm: 'NONE', significance: 5 })).toBe(false);
  });

  it('sends nothing when the push keys are not configured', async () => {
    delete process.env.ERENA_VAPID_PUBLIC_KEY;
    delete process.env.ERENA_VAPID_PRIVATE_KEY;
    expect(await sendPush(null, { title: 't' })).toBe(0);
  });
});
