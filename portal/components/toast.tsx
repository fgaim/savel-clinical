'use client';

/**
 * Toasts, ported from Savel (contexts/ToastContext.tsx): bottom-centre, at most three, an icon per
 * variant, an optional action, auto-dismiss with a progress bar.
 *
 * erena's actions are server actions that redirect, so pages raise toasts by rendering
 * <Toast variant="success">Saved.</Toast> where they used to print an inline notice. The toast
 * is shown once and the query parameters that carried it are removed from the URL, so a reload
 * or a repeat of the same action shows it again only when it really happened again.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { CircleX, CircleCheck, CircleAlert, Info, X } from 'lucide-react';

export type ToastVariant = 'error' | 'success' | 'warning' | 'info';

type ToastAction = { label: string; onClick: () => void };
type ToastItem = { id: string; message: React.ReactNode; variant: ToastVariant; action?: ToastAction | React.ReactNode; duration: number };
type ToastContextType = { show: (message: React.ReactNode, variant?: ToastVariant, action?: ToastAction | React.ReactNode) => void; dismiss: (id: string) => void };

const ToastContext = createContext<ToastContextType | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

const variantStyles: Record<ToastVariant, { bg: string; text: string; border: string; accent: string; icon: typeof CircleX }> = {
  error: { bg: 'bg-red-500/10', text: 'text-red-700 dark:text-red-300', border: 'border-red-500/20', accent: 'bg-red-500', icon: CircleX },
  success: { bg: 'bg-green-500/10', text: 'text-green-700 dark:text-green-300', border: 'border-green-500/20', accent: 'bg-green-500', icon: CircleCheck },
  warning: { bg: 'bg-amber-500/10', text: 'text-amber-700 dark:text-amber-300', border: 'border-amber-500/20', accent: 'bg-amber-500', icon: CircleAlert },
  info: { bg: 'bg-blue-500/10', text: 'text-blue-700 dark:text-blue-300', border: 'border-blue-500/20', accent: 'bg-blue-500', icon: Info },
};

const MAX_TOASTS = 3;
const isAction = (a: unknown): a is ToastAction => !!a && typeof a === 'object' && 'onClick' in a && 'label' in a;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const show = useCallback((message: React.ReactNode, variant: ToastVariant = 'error', action?: ToastAction | React.ReactNode) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const duration = action ? 8000 : 5000;
    setToasts((prev) => {
      const next = [...prev, { id, message, variant, action, duration }];
      return next.length > MAX_TOASTS ? next.slice(-MAX_TOASTS) : next;
    });
    timersRef.current.set(id, setTimeout(() => dismiss(id), duration));
  }, [dismiss]);

  return (
    <ToastContext.Provider value={{ show, dismiss }}>
      {children}
      <div className="pointer-events-none fixed bottom-6 left-1/2 z-[60] flex -translate-x-1/2 flex-col gap-2">
        <AnimatePresence mode="popLayout">
          {toasts.map((toast) => {
            const style = variantStyles[toast.variant];
            const Icon = style.icon;
            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: 20, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 20, scale: 0.95 }}
                transition={{ duration: 0.2 }}
                role={toast.variant === 'error' ? 'alert' : 'status'}
                className={`pointer-events-auto relative flex w-[min(28rem,90vw)] max-w-md items-start gap-3 overflow-hidden rounded-xl border bg-card/95 px-4 py-3 shadow-lg backdrop-blur-sm ${style.border}`}
              >
                <Icon className={`mt-0.5 h-5 w-5 flex-shrink-0 ${style.text}`} />
                <div className={`min-w-0 flex-1 text-sm ${style.text}`}>{toast.message}</div>
                {toast.action && (isAction(toast.action) ? (
                  <button onClick={toast.action.onClick} className={`flex-shrink-0 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${style.bg} ${style.text} ${style.border} hover:opacity-80`}>{toast.action.label}</button>
                ) : <div className={`flex-shrink-0 ${style.text}`}>{toast.action}</div>)}
                <button onClick={() => dismiss(toast.id)} className="flex-shrink-0 text-muted-foreground transition-colors hover:text-foreground" aria-label="Dismiss"><X className="h-4 w-4" /></button>
                <motion.div initial={{ scaleX: 1 }} animate={{ scaleX: 0 }} transition={{ duration: toast.duration / 1000, ease: 'linear' }} className={`absolute right-0 bottom-0 left-0 h-0.5 origin-left opacity-40 ${style.accent}`} />
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

/** Query parameters that only carry a one-time notice; removed once the toast is shown. */
const NOTICE_PARAMS = [
  'saved', 'error', 'ran', 'queued', 'done', 'did', 'to', 'prev', 'set', 'published', 'msg',
  'photoError', 'sent', 'created', 'invited', 'mfa', 'pw', 'regenerating', 'responded',
  'bulk', 'n', 'started', 'labelling', 'followed', 'retried', 'removed', 'added', 'skipped', 'invalid', 'merged', 'retried',
  'sending', 'token', 'joined', 'drafting', 'factchecking', 'moved', 'closed', 'voted', 'reopened', 'undone', 'unmerged',
];

/**
 * Raise a toast from a server-rendered page. Showing it is an effect by nature (a timer and the
 * URL clean-up), which is why this is one of the few places that uses one.
 */
export function Toast({ variant = 'success', action, children, keep = [] }: { variant?: ToastVariant; action?: React.ReactNode; children: React.ReactNode; keep?: string[] }) {
  const { show } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const shownKey = useRef<string | null>(null);
  const noticeKey = NOTICE_PARAMS.filter((k) => !keep.includes(k) && params.has(k)).map((k) => `${k}=${params.get(k)}`).join('&') || 'once';
  useEffect(() => {
    if (shownKey.current === noticeKey) return;
    shownKey.current = noticeKey;
    show(children, variant, action);
    const rest = new URLSearchParams(params.toString());
    for (const k of NOTICE_PARAMS) if (!keep.includes(k)) rest.delete(k);
    const q = rest.toString();
    router.replace(`${pathname}${q ? `?${q}` : ''}${window.location.hash}`, { scroll: false });
  }, [noticeKey]); // eslint-disable-line react-hooks/exhaustive-deps -- fire once per distinct notice
  return null;
}
