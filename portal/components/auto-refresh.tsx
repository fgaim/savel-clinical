'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Re-renders the page from the server every few seconds while something it shows is still
 * running in the background (a job, a queue), so nobody has to reload. Render it only while
 * there is something to wait for; it pauses while the tab is hidden and stops after `forMs`.
 */
export function AutoRefresh({ everyMs = 5_000, forMs = 60 * 60_000 }: { everyMs?: number; forMs?: number }) {
  const router = useRouter();
  // A timer is browser-only state: an effect is the right tool here.
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - started > forMs) return clearInterval(t);
      router.refresh();
    }, everyMs);
    return () => clearInterval(t);
  }, [router, everyMs, forMs]);
  return null;
}
