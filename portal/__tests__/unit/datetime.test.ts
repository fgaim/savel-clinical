import { describe, it, expect } from 'vitest';
import { datePrefs, formatDate, formatDateTime, formatTime, validTimeZone } from '@/lib/datetime';

// 2026-11-14 23:30:05 UTC: the next day in Asmara (UTC+3), the same day in New York.
const t = new Date('2026-11-14T23:30:05Z');

describe('date & time preferences', () => {
  it('defaults to ISO dates, a 24-hour clock and UTC (named)', () => {
    const p = datePrefs({});
    expect(formatDateTime(t, p)).toBe('2026-11-14 23:30 UTC');
  });

  it('converts to the chosen zone, crossing midnight', () => {
    const p = datePrefs({ timezone: 'Africa/Asmara' });
    expect(formatDate(t, p)).toBe('2026-11-15');
    expect(formatDateTime(t, p)).toBe('2026-11-15 02:30');
  });

  it('uses the browser zone when none is chosen, and the chosen one over it', () => {
    expect(datePrefs({}, 'America/New_York').timeZone).toBe('America/New_York');
    expect(datePrefs({ timezone: 'Europe/Stockholm' }, 'America/New_York').timeZone).toBe('Europe/Stockholm');
    expect(datePrefs({}, 'Not/AZone').timeZone).toBe('UTC');
  });

  it('formats European and US dates and a 12-hour clock', () => {
    const ny = { timezone: 'America/New_York', timeFormat: '12' };
    expect(formatDate(t, datePrefs({ ...ny, dateFormat: 'us' }))).toBe('11/14/2026');
    expect(formatDate(t, datePrefs({ ...ny, dateFormat: 'eu' }))).toBe('14/11/2026');
    expect(formatTime(t, datePrefs(ny))).toBe('6:30 PM');
    expect(formatTime(new Date('2026-11-14T05:00:00Z'), datePrefs({ timeFormat: '12' }))).toBe('5:00 AM');
    expect(formatTime(new Date('2026-11-14T00:15:00Z'), datePrefs({ timeFormat: '12' }))).toBe('12:15 AM');
    expect(formatTime(t, datePrefs({}), true)).toBe('23:30:05');
  });

  it('uses current zone names for old ones browsers report', () => {
    expect(validTimeZone('Africa/Asmera')).toBe('Africa/Asmara');
    expect(datePrefs({}, 'Africa/Asmera').timeZone).toBe('Africa/Asmara');
  });

  it('rejects unknown zones and formats', () => {
    expect(validTimeZone('Mars/Olympus')).toBeNull();
    expect(datePrefs({ dateFormat: 'xx', timeFormat: '7' })).toEqual({ timeZone: 'UTC', dateFormat: 'iso', timeFormat: '24' });
  });
});
