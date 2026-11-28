import { beforeEach, describe, expect, it, vi } from 'vitest';

let spend = 0;
const stored = new Map<string, unknown>();
const notified: string[] = [];
const redisKeys = new Set<string>();
vi.mock('@/lib/prisma', () => ({
  prisma: {
    llmUsage: { aggregate: async () => ({ _sum: { costUsd: spend } }) },
    setting: { findMany: async () => [...stored].map(([key, value]) => ({ key, value })), deleteMany: async () => ({ count: 0 }) },
    user: { findMany: async () => [{ id: 'admin' }] },
  },
}));
vi.mock('@/lib/notify', () => ({ notify: async (_ids: string[], n: { title: string }) => { notified.push(n.title); return 1; } }));
vi.mock('@/lib/queue', () => ({ redis: () => ({ set: async (k: string) => (redisKeys.has(k) ? null : (redisKeys.add(k), 'OK')) }) }));

const { SETTINGS, validate } = await import('@/lib/settings');
const budget = await import('@/lib/budget');

async function setBudget(usd: string, alert = '80') {
  stored.set('budget.monthlyUsd', usd);
  stored.set('budget.alertPercent', alert);
  // Settings are cached briefly; a fresh module state per case keeps the tests independent.
  const { resetSetting } = await import('@/lib/settings');
  await resetSetting('__none__').catch(() => {});
  budget.resetBudgetCheck();
}

describe('number settings', () => {
  const def = (key: string) => SETTINGS.find((d) => d.key === key)!;
  it('keep values in range, and allow blank only where optional', () => {
    expect(validate(def('clinical.snoozeDays'), '45', [])).toBe('45');
    expect(() => validate(def('clinical.snoozeDays'), '400', [])).toThrow(/1 to 180/);
    expect(() => validate(def('clinical.snoozeDays'), '', [])).toThrow();
    expect(validate(def('budget.monthlyUsd'), '', [])).toBe('');
    expect(validate(def('budget.monthlyUsd'), '25.5', [])).toBe('25.5');
    expect(() => validate(def('budget.monthlyUsd'), 'lots', [])).toThrow();
  });
});

describe('monthly AI budget', () => {
  beforeEach(() => { notified.length = 0; redisKeys.clear(); });
  it('lets work through when no budget is set', async () => {
    spend = 500; await setBudget('');
    expect(await budget.withinBudget()).toBe(true);
    expect(notified).toEqual([]);
  });
  it('warns the admins once when spend passes the alert share, and keeps working', async () => {
    spend = 85; await setBudget('100');
    expect(await budget.withinBudget()).toBe(true);
    budget.resetBudgetCheck();
    expect(await budget.withinBudget()).toBe(true);
    expect(notified).toEqual(["AI spend has passed 80% of this month's budget"]);
  });
  it('pauses AI work once the budget is spent, and says so once', async () => {
    spend = 100; await setBudget('100');
    expect(await budget.withinBudget()).toBe(false);
    budget.resetBudgetCheck();
    expect(await budget.withinBudget()).toBe(false);
    expect(notified).toEqual(['The monthly AI budget is spent: AI work is paused']);
  });
});
