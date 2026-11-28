import Link from 'next/link';
import { List, LayoutGrid, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import clsx from 'clsx';
import { urlWith } from '@/components/ui';

export type ViewMode = 'list' | 'tiles' | 'calendar';

export function viewParam(v: string | undefined): ViewMode {
  return v === 'tiles' || v === 'calendar' ? v : 'list';
}

/** List / Tiles / Calendar switch that keeps the other query params. */
export function ViewSwitcher({ base, params, view }: { base: string; params: Record<string, string | undefined>; view: ViewMode }) {
  const opts: [ViewMode, string, typeof List][] = [['list', 'List', List], ['tiles', 'Tiles', LayoutGrid], ['calendar', 'Calendar', CalendarDays]];
  return (
    <div className="inline-flex rounded-lg border border-border bg-card p-0.5" role="group" aria-label="View">
      {opts.map(([v, label, Icon]) => (
        <Link key={v} href={urlWith(base, { ...params, mode: v === 'list' ? undefined : v, page: undefined, month: v === 'calendar' ? params.month : undefined })} aria-pressed={view === v} title={label} aria-label={label}
          className={clsx('flex items-center rounded-md px-2 py-1.5 transition-colors', view === v ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:text-foreground')}>
          <Icon className="h-4 w-4" />
        </Link>
      ))}
    </div>
  );
}

export function TileGrid({ children }: { children: React.ReactNode }) {
  return <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{children}</ul>;
}

/** "YYYY-MM" for the requested month, defaulting to the current one. */
export function monthParam(v: string | undefined): { year: number; month: number; key: string; start: Date; end: Date } {
  const now = new Date();
  const m = v?.match(/^(\d{4})-(\d{2})$/);
  const year = m ? Number(m[1]) : now.getUTCFullYear();
  const month = m ? Math.min(12, Math.max(1, Number(m[2]))) : now.getUTCMonth() + 1;
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));
  return { year, month, key: `${year}-${String(month).padStart(2, '0')}`, start, end };
}

/** A day as a [start, end) range in UTC, for Prisma date filters. */
export function dayRange(day: string | undefined): { gte: Date; lt: Date } | undefined {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const start = new Date(`${day}T00:00:00Z`);
  return { gte: start, lt: new Date(start.getTime() + 86_400_000) };
}

/** Calendar categories: each entry may carry one, counted per day with its label. */
export type CalendarTone = 'red' | 'amber' | 'info' | 'green';
const TONE_META: Record<CalendarTone, { cls: string }> = {
  red: { cls: 'bg-red-500/15 text-red-700 dark:text-red-300' },
  amber: { cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300' },
  info: { cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  green: { cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
};

export type CalendarEntry = { date: Date; tone?: CalendarTone; label?: string; title?: string; href?: string };

/**
 * Month calendar. Each day shows its count, a bar per category, and up to `preview` titles.
 * Clicking a day opens `dayHref(day)`, usually the list filtered to that day.
 */
export function MonthCalendar({ entries, month, monthHref, dayHref, preview = 2 }: {
  entries: CalendarEntry[]; month: { year: number; month: number; key: string }; monthHref: (key: string) => string; dayHref: (day: string) => string; preview?: number;
}) {
  const first = new Date(Date.UTC(month.year, month.month - 1, 1));
  const days = new Date(Date.UTC(month.year, month.month, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // weeks start on Monday
  const byDay = new Map<number, CalendarEntry[]>();
  for (const e of entries) {
    const d = e.date.getUTCDate();
    byDay.set(d, [...(byDay.get(d) ?? []), e]);
  }
  const max = Math.max(1, ...[...byDay.values()].map((v) => v.length));
  const prev = new Date(Date.UTC(month.year, month.month - 2, 1));
  const next = new Date(Date.UTC(month.year, month.month, 1));
  const key = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const today = new Date().toISOString().slice(0, 10);
  const title = first.toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <Link href={monthHref(key(prev))} className="btn btn-ghost px-2" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
        <h2 className="font-semibold">{title}</h2>
        <Link href={monthHref(key(next))} className="btn btn-ghost px-2" aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
      </div>
      <div className="grid grid-cols-7 border-b border-border text-center text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-2">{d}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((d, i) => {
          if (d === null) return <div key={`x${i}`} className="min-h-24 border-r border-b border-border bg-muted/20 last:border-r-0" />;
          const dayKey = `${month.key}-${String(d).padStart(2, '0')}`;
          const list = byDay.get(d) ?? [];
          const counts = [...new Map(list.filter((e) => e.tone && e.label).map((e) => [`${e.tone}|${e.label}`, { tone: e.tone!, label: e.label!, n: list.filter((x) => x.tone === e.tone && x.label === e.label).length }])).values()];
          const heat = list.length / max;
          const cellBody = (
            <>
              <div className="flex items-center justify-between">
                <span className={clsx('flex h-6 w-6 items-center justify-center rounded-full text-xs tabular-nums', dayKey === today ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground')}>{d}</span>
                {list.length > 0 && <span className="text-xs font-semibold tabular-nums">{list.length}</span>}
              </div>
              {counts.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {counts.map((c) => <span key={`${c.tone}${c.label}`} className={clsx('rounded px-1 text-[10px] font-medium', TONE_META[c.tone].cls)}>{c.n} {c.label}</span>)}
                </div>
              )}
              <ul className="mt-1 hidden space-y-0.5 md:block">
                {list.filter((e) => e.title).slice(0, preview).map((e, j) => <li key={j} className="truncate text-[11px] text-muted-foreground group-hover:text-foreground">{e.title}</li>)}
              </ul>
            </>
          );
          if (!list.length) {
            return (
              <div key={dayKey} className={clsx('min-h-24 border-b border-border p-1.5 md:min-h-28 md:p-2', (i + 1) % 7 ? 'border-r' : '')}>
                {cellBody}
              </div>
            );
          }
          return (
            <Link key={dayKey} href={dayHref(dayKey)}
              className={clsx('group min-h-24 border-b border-border p-1.5 transition-colors hover:bg-primary/5 md:min-h-28 md:p-2', (i + 1) % 7 ? 'border-r' : '')}
              style={{ backgroundColor: `color-mix(in srgb, var(--primary) ${Math.round(heat * 14)}%, transparent)` }}>
              {cellBody}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
