'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';

/**
 * A GET filter form that applies itself: typing in a search box applies after a short pause,
 * a select, checkbox or date applies at once, and Enter applies immediately. Empty fields are
 * left out of the URL, and the page number resets (a new filter starts at page 1). Without
 * JavaScript it is still an ordinary form.
 */
export function AutoForm({ action, className, children, role }: { action: string; className?: string; children: React.ReactNode; role?: string }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const apply = (form: HTMLFormElement) => {
    if (timer.current) clearTimeout(timer.current);
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (typeof v === 'string' && v.trim() && k !== 'page') params.append(k, v.trim());
    const [path, base] = action.split('?');
    const merged = new URLSearchParams(base);
    for (const k of new Set([...merged.keys()])) if (form.elements.namedItem(k) || k === 'page') merged.delete(k);
    for (const [k, v] of params) merged.append(k, v);
    const qs = merged.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  };

  return (
    <form
      action={action}
      role={role}
      className={className}
      onSubmit={(e) => { e.preventDefault(); apply(e.currentTarget); }}
      onInput={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (t.tagName !== 'INPUT' || !['text', 'search', ''].includes(t.type)) return;
        const form = e.currentTarget;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => apply(form), 350);
      }}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (t.tagName === 'SELECT' || ['checkbox', 'radio', 'date'].includes(t.type)) apply(e.currentTarget);
      }}
    >
      {children}
    </form>
  );
}
