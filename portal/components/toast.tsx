'use client';

import { createContext, useCallback, useContext, useState } from 'react';
import clsx from 'clsx';
import { X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'warning' | 'info';
type ToastItem = { id: number; kind: ToastKind; message: string };

const ToastCtx = createContext<{ push: (kind: ToastKind, message: string) => void } | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const push = useCallback((kind: ToastKind, message: string) => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, kind, message }]);
    setTimeout(() => setItems((prev) => prev.filter((x) => x.id !== id)), 4500);
  }, []);

  const dismiss = (id: number) => setItems((prev) => prev.filter((x) => x.id !== id));

  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex flex-col gap-2">
        {items.map((t) => (
          <div
            key={t.id}
            className={clsx(
              'pointer-events-auto flex items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm shadow-lg',
              t.kind === 'error' && 'border-red-500/30 bg-red-500/15 text-red-900 dark:text-red-200',
              t.kind === 'warning' && 'border-amber-500/30 bg-amber-500/15 text-amber-900 dark:text-amber-200',
              t.kind === 'success' && 'border-emerald-500/30 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200',
              t.kind === 'info' && 'border-border bg-card text-foreground',
            )}
          >
            <span>{t.message}</span>
            <button type="button" onClick={() => dismiss(t.id)} className="opacity-60 hover:opacity-100" aria-label="Dismiss">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return {
    success: (m: string) => ctx.push('success', m),
    error: (m: string) => ctx.push('error', m),
    warning: (m: string) => ctx.push('warning', m),
    info: (m: string) => ctx.push('info', m),
  };
}
