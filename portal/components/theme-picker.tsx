'use client';

import { useTheme } from 'next-themes';
import { useState } from 'react';
import { Check, ChevronRight, Palette } from 'lucide-react';
import { THEMES } from '@/lib/themes';

/*
 * Previews read the theme's CSS variables directly (`bg-(--primary)`), not the Tailwind color
 * utilities: `@theme` resolves `--color-*` once at :root, so a nested `theme-*` class would not
 * re-colour `bg-primary`. Setting the class on the preview's own element scopes the variables.
 */

/** A miniature page in the theme's own colors (Savel's theme cards). */
function ThemePreview() {
  return (
    <div className="h-full w-full bg-(--background) p-2.5">
      <div className="space-y-1.5 rounded-md border border-(--border) bg-(--card) p-2 shadow-sm">
        <div className="h-1.5 w-3/5 rounded-full bg-(--foreground)/80" />
        <div className="h-1.5 w-4/5 rounded-full bg-(--muted-foreground)/50" />
        <div className="flex gap-1 pt-0.5">
          <div className="h-2 w-7 rounded-full bg-(--primary)" />
          <div className="h-2 w-7 rounded-full bg-(--accent)" />
        </div>
      </div>
    </div>
  );
}

/** A theme's icon in its own colors: the primary on the theme's background, as a small tile. */
function ThemeTile({ value, icon: Icon }: { value: string; icon: (typeof THEMES)[number]['icon'] }) {
  return (
    <span aria-hidden className={`theme-${value} flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-(--border) bg-(--background)`}>
      <Icon className="h-3 w-3 text-(--primary)" />
    </span>
  );
}

/**
 * The user menu's theme control: one row naming the current theme, which opens the labelled list
 * in place (dark themes, then light), so the menu stays short and nothing is guessed from a dot.
 * Settings → Appearance has the full preview cards.
 */
export function ThemeMenu() {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const current = THEMES.find((t) => t.value === theme);
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
        <Palette className="h-4 w-4" />
        <span className="flex-1 text-left">Theme</span>
        {current && <span className="flex items-center gap-1.5 text-xs"><ThemeTile value={current.value} icon={current.icon} />{current.label}</span>}
        <ChevronRight className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="grid grid-cols-2 gap-1 px-1 pb-1" role="group" aria-label="Theme">
          {THEMES.map((t) => {
            const on = theme === t.value;
            return (
              <button key={t.value} type="button" onClick={() => setTheme(t.value)} aria-pressed={on}
                className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${on ? 'bg-primary/15 text-primary' : 'hover:bg-muted'}`}>
                <ThemeTile value={t.value} icon={t.icon} />{t.label}{on && <Check className="ml-auto h-3 w-3" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Theme cards that preview each theme's real surfaces and accents. */
export function ThemePicker() {
  const { theme, setTheme } = useTheme();
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {THEMES.map((t) => {
        const on = theme === t.value;
        return (
          // The chosen theme is only known in the browser (localStorage), so selection lives in one
          // attribute that may differ from the server render; children style off it via `group-data`.
          <button
            key={t.value}
            type="button"
            onClick={() => setTheme(t.value)}
            aria-pressed={on}
            data-on={on}
            suppressHydrationWarning
            className="group overflow-hidden rounded-xl border border-border text-left transition-all hover:border-input hover:shadow-sm data-[on=true]:border-primary data-[on=true]:shadow-md data-[on=true]:ring-2 data-[on=true]:ring-primary/40"
          >
            <div className={`theme-${t.value} h-[4.5rem]`}><ThemePreview /></div>
            <div className="flex items-center justify-between border-t border-border bg-card px-3 py-2">
              <span className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground group-data-[on=true]:text-primary"><t.icon className="h-4 w-4" />{t.label}</span>
              <Check className="hidden h-4 w-4 text-primary group-data-[on=true]:block" />
            </div>
          </button>
        );
      })}
    </div>
  );
}
