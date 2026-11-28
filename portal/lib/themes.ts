import { Sun, Moon, Sunset, Waves, Leaf, Flower2, Feather, type LucideIcon } from 'lucide-react';

/**
 * Selectable color themes (ported from savel-core). Values map to `theme-<value>` classes on
 * <html>, defined in app/globals.css. Dark-family themes must also be listed in the
 * `@custom-variant dark (...)` selector there.
 */
export type ThemeFamily = 'light' | 'dark';

export interface ThemeDefinition {
  value: string;
  label: string;
  family: ThemeFamily;
  icon: LucideIcon;
}

export const THEMES: ThemeDefinition[] = [
  { value: 'green', label: 'Green', family: 'dark', icon: Leaf },
  { value: 'dark', label: 'Night', family: 'dark', icon: Moon },
  { value: 'darker', label: 'Zinc', family: 'dark', icon: Moon },
  { value: 'solarized', label: 'Solarized', family: 'dark', icon: Sunset },
  { value: 'light', label: 'Light', family: 'light', icon: Sun },
  { value: 'paper', label: 'Paper', family: 'light', icon: Feather },
  { value: 'blue', label: 'Blue', family: 'light', icon: Waves },
  { value: 'red', label: 'Red', family: 'light', icon: Flower2 },
];

export const DEFAULT_THEME = 'light';
export const THEME_VALUES = THEMES.map((t) => t.value);
// 'purple' was retired for 'blue'; browsers that stored it get the replacement.
export const THEME_CLASS_MAP: Record<string, string> = { ...Object.fromEntries(THEME_VALUES.map((v) => [v, `theme-${v}`])), purple: 'theme-blue' };
