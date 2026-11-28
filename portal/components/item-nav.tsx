'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function ItemQueueNav({ prevId, nextId, queueLabel }: { prevId: string | null; nextId: string | null; queueLabel?: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      if (e.key === 'j' && nextId) {
        e.preventDefault();
        router.push(`/items/${nextId}`);
      } else if (e.key === 'k' && prevId) {
        e.preventDefault();
        router.push(`/items/${prevId}`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prevId, nextId, router]);

  if (!prevId && !nextId) return null;
  const scope = queueLabel ? ` in ${queueLabel}` : '';
  return (
    <div className="inline-flex items-center rounded-lg border border-border bg-card p-0.5 text-xs" role="group" aria-label={`Navigate${scope}`}>
      {prevId ? (
        <Link href={`/items/${prevId}`} className="flex items-center gap-1 rounded-md px-2 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" title={`Previous item${scope} (shortcut: K)`}>
          <ChevronLeft className="h-3.5 w-3.5" />Prev <kbd className="hidden rounded border border-border px-1 text-[10px] opacity-70 sm:inline">K</kbd>
        </Link>
      ) : (
        <span className="flex items-center gap-1 px-2 py-1 text-muted-foreground/40"><ChevronLeft className="h-3.5 w-3.5" />Prev</span>
      )}
      <span className="h-4 w-px bg-border" aria-hidden />
      {nextId ? (
        <Link href={`/items/${nextId}`} className="flex items-center gap-1 rounded-md px-2 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" title={`Next item${scope} (shortcut: J)`}>
          Next <kbd className="hidden rounded border border-border px-1 text-[10px] opacity-70 sm:inline">J</kbd><ChevronRight className="h-3.5 w-3.5" />
        </Link>
      ) : (
        <span className="flex items-center gap-1 px-2 py-1 text-muted-foreground/40">Next<ChevronRight className="h-3.5 w-3.5" /></span>
      )}
    </div>
  );
}
