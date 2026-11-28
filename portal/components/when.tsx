'use client';

import { createContext, useContext } from 'react';
import { DEFAULT_DATE_PREFS, formatDate, formatDateTime, olderThanMonth, type DatePrefs } from '@/lib/datetime';
import { timeAgo } from '@/components/ui';

/** The signed-in person's date and time preferences, from the app and admin layouts. */
const DatePrefsContext = createContext<DatePrefs>(DEFAULT_DATE_PREFS);

export function DatePrefsProvider({ prefs, children }: { prefs: DatePrefs; children: React.ReactNode }) {
  return <DatePrefsContext.Provider value={prefs}>{children}</DatePrefsContext.Provider>;
}

export function useDatePrefs(): DatePrefs {
  return useContext(DatePrefsContext);
}

/** A moment in the reader's timezone and format: `date` alone, or date and time. */
export function When({ date, time = false, seconds = false, className }: { date: Date | string | null | undefined; time?: boolean; seconds?: boolean; className?: string }) {
  const p = useDatePrefs();
  if (!date) return <span className={className}>–</span>;
  const d = new Date(date);
  const full = formatDateTime(d, p, seconds);
  return <time dateTime={d.toISOString()} title={time ? undefined : full} className={className}>{time ? full : formatDate(d, p)}</time>;
}

/** "3h ago", with the exact date and time (in the reader's timezone) on hover. */
export function Ago({ date, className }: { date: Date | string | null | undefined; className?: string }) {
  const p = useDatePrefs();
  if (!date) return <span className={className}>-</span>;
  const d = new Date(date);
  // The relative text depends on the clock, which moves between the server render and hydration.
  // Past a month, timeAgo gives a plain date: give it in the reader's format instead.
  return <time dateTime={d.toISOString()} title={formatDateTime(d, p)} className={className} suppressHydrationWarning>{olderThanMonth(d) ? formatDate(d, p) : timeAgo(d)}</time>;
}
