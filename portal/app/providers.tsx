'use client';

import { ThemeProvider } from 'next-themes';
import { DEFAULT_THEME, THEME_CLASS_MAP, THEME_VALUES } from '@/lib/themes';
import { ToastProvider } from '@/components/toast';

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  return (
    <ThemeProvider attribute="class" defaultTheme={DEFAULT_THEME} enableSystem={false} nonce={nonce} themes={[...THEME_VALUES, 'purple']} value={THEME_CLASS_MAP}>
      <ToastProvider>{children}</ToastProvider>
    </ThemeProvider>
  );
}
