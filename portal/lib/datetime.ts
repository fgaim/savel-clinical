/**
 * Dates and times as each person prefers them (Settings → Profile → Date & time): their timezone,
 * a date format and a 12- or 24-hour clock. Pure, so server and browser render the same text.
 *
 * Not for calendar days that are not moments (a brief's date, a chart's UTC day): converting
 * those to a timezone could move them to the neighbouring day.
 */
export type DateFormat = 'iso' | 'eu' | 'us';
export type TimeFormat = '24' | '12';
export type DatePrefs = { timeZone: string; dateFormat: DateFormat; timeFormat: TimeFormat };

export const DATE_FORMATS: { value: DateFormat; label: string; example: string }[] = [
  { value: 'iso', label: 'ISO', example: '2026-11-14' },
  { value: 'eu', label: 'European', example: '14/11/2026' },
  { value: 'us', label: 'US', example: '11/14/2026' },
];
export const TIME_FORMATS: { value: TimeFormat; label: string; example: string }[] = [
  { value: '24', label: '24-hour', example: '17:30' },
  { value: '12', label: '12-hour', example: '5:30 PM' },
];

/** The browser's IANA zone, written by a small script in the root layout. */
export const TZ_COOKIE = 'clinical_tz';

export const DEFAULT_DATE_PREFS: DatePrefs = { timeZone: 'UTC', dateFormat: 'iso', timeFormat: '24' };

/** Old names some browsers and ICU builds still report (Chrome says "Africa/Asmera"), and the current ones. */
const ZONE_RENAMES: Record<string, string> = {
  'Africa/Asmera': 'Africa/Asmara', 'Europe/Kiev': 'Europe/Kyiv', 'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon',
};

function zoneWorks(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** A valid IANA zone name under its current spelling, or null. */
export function validTimeZone(tz: string | null | undefined): string | null {
  if (!tz) return null;
  const current = ZONE_RENAMES[tz];
  if (current && zoneWorks(current)) return current;
  return zoneWorks(tz) ? tz : null;
}

/** Every zone this runtime knows, under current spellings, for a picker. */
export function timeZoneList(): string[] {
  return [...new Set(Intl.supportedValuesOf('timeZone').map((z) => validTimeZone(z) ?? z))].sort();
}

export function datePrefs(p: { timezone?: string | null; dateFormat?: string | null; timeFormat?: string | null }, browserZone?: string | null): DatePrefs {
  return {
    timeZone: validTimeZone(p.timezone) ?? validTimeZone(browserZone) ?? 'UTC',
    dateFormat: DATE_FORMATS.some((f) => f.value === p.dateFormat) ? (p.dateFormat as DateFormat) : 'iso',
    timeFormat: p.timeFormat === '12' ? '12' : '24',
  };
}

function parts(d: Date, p: DatePrefs, seconds: boolean) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: p.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), hourCycle: 'h23',
  });
  const o = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { y: o.year, m: o.month, d: o.day, h: Number(o.hour), min: o.minute, s: o.second };
}

export function formatDate(date: Date | string, p: DatePrefs): string {
  const x = parts(new Date(date), p, false);
  return p.dateFormat === 'us' ? `${x.m}/${x.d}/${x.y}` : p.dateFormat === 'eu' ? `${x.d}/${x.m}/${x.y}` : `${x.y}-${x.m}-${x.d}`;
}

export function formatTime(date: Date | string, p: DatePrefs, seconds = false): string {
  const x = parts(new Date(date), p, seconds);
  const sec = seconds ? `:${x.s}` : '';
  if (p.timeFormat === '12') return `${x.h % 12 || 12}:${x.min}${sec} ${x.h < 12 ? 'AM' : 'PM'}`;
  return `${String(x.h).padStart(2, '0')}:${x.min}${sec}`;
}

/** Date and time; UTC is named, so a reader who has not set a zone knows which clock it is. */
export function formatDateTime(date: Date | string, p: DatePrefs, seconds = false): string {
  return `${formatDate(date, p)} ${formatTime(date, p, seconds)}${p.timeZone === 'UTC' ? ' UTC' : ''}`;
}

/** Older than a month: past that, a relative time ("45d ago") reads worse than the date. */
export function olderThanMonth(date: Date | string): boolean {
  return Date.now() - new Date(date).getTime() >= 30 * 86_400_000;
}

/** Milliseconds a zone is ahead of UTC at an instant. */
function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(at.getTime() / 1000) * 1000;
}

/** An instant as a datetime-local input value (YYYY-MM-DDTHH:mm) in a zone. */
export function toLocalInput(d: Date, timeZone: string): string {
  return new Date(d.getTime() + zoneOffsetMs(d, timeZone)).toISOString().slice(0, 16);
}

/** A datetime-local input value (wall-clock time in a zone) as an instant; null when malformed. */
export function fromLocalInput(s: string, timeZone: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return null;
  const wall = new Date(`${s}:00Z`);
  if (Number.isNaN(wall.getTime())) return null;
  // Two passes settle the offset across a daylight-saving change.
  const first = new Date(wall.getTime() - zoneOffsetMs(wall, timeZone));
  return new Date(wall.getTime() - zoneOffsetMs(first, timeZone));
}
