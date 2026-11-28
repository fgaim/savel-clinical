'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/**
 * Re-renders the page from the server while an agent is working on it (E127), so nobody is
 * told to refresh. When a requested draft or fact-check arrives, replaces the query string
 * with `?draftReady=1` / `?checkReady=1` so the user gets an immediate completion toast.
 */
export function RefreshWhileWaiting({
  everyMs = 3_000,
  forMs = 5 * 60_000,
  draftCount,
  factCheckCount,
  drafting = false,
  checking = false,
}: {
  everyMs?: number;
  forMs?: number;
  draftCount?: number;
  factCheckCount?: number;
  drafting?: boolean;
  checking?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const initialDrafts = useRef(draftCount);
  const initialChecks = useRef(factCheckCount);

  useEffect(() => {
    if (drafting && draftCount !== undefined && initialDrafts.current !== undefined && draftCount > initialDrafts.current) {
      router.replace(`${pathname}?draftReady=1`, { scroll: false });
      return;
    }
    if (checking && factCheckCount !== undefined && initialChecks.current !== undefined && factCheckCount > initialChecks.current) {
      router.replace(`${pathname}?checkReady=1`, { scroll: false });
    }
  }, [draftCount, factCheckCount, drafting, checking, pathname, router]);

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
