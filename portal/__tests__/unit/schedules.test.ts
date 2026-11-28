import { describe, expect, it } from 'vitest';
import { parseSimpleCron, simpleCron, asmaraTime, everyLabel, scheduledFor } from '@/lib/schedules';

describe('schedules', () => {
  it('reads daily and weekly crons as a time and weekday', () => {
    expect(parseSimpleCron('30 5 * * *')).toEqual({ time: '05:30' });
    expect(parseSimpleCron('0 9 * * 5')).toEqual({ time: '09:00', weekday: 5 });
    expect(parseSimpleCron('*/15 * * * *')).toBeNull();
  });
  it('writes them back', () => {
    expect(simpleCron('05:30')).toBe('30 5 * * *');
    expect(simpleCron('09:00', 5)).toBe('0 9 * * 5');
    expect(() => simpleCron('25:00')).toThrow();
  });
  it('shows Asmara time (UTC+3)', () => {
    expect(asmaraTime('05:30')).toBe('08:30');
    expect(asmaraTime('22:15')).toBe('01:15 (next day)');
  });
  it('dates a scheduled job by when it was due, not when it was queued', () => {
    const queued = Date.parse('2026-11-05T23:58:34Z'); // worker start
    const due = Date.parse('2026-11-06T05:30:00Z');
    expect(scheduledFor({ timestamp: queued, opts: { prevMillis: due, delay: due - queued } }).toISOString()).toBe('2026-11-06T05:30:00.000Z');
    expect(scheduledFor({ timestamp: queued, opts: { delay: due - queued } }).toISOString()).toBe('2026-11-06T05:30:00.000Z');
    expect(scheduledFor({ timestamp: due, opts: {} }).toISOString()).toBe('2026-11-06T05:30:00.000Z');
  });
  it('labels intervals', () => {
    expect(everyLabel(5 * 60_000)).toBe('Every 5 minutes');
    expect(everyLabel(6 * 3_600_000)).toBe('Every 6 hours');
  });
});
