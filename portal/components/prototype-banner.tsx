import { FlaskConical } from 'lucide-react';

/**
 * Mandatory persistent prototype disclaimer (PROTOTYPE_SPEC.md §1, §4.7).
 * Rendered at the root layout so every screen displays it.
 */
export function PrototypeBanner() {
  return (
    <div
      role="banner"
      aria-label="Prototype disclaimer"
      className="sticky top-0 z-50 flex items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 backdrop-blur-sm"
    >
      <FlaskConical className="h-3.5 w-3.5 shrink-0" />
      <span>Research prototype. Synthetic data. Not for clinical use.</span>
    </div>
  );
}
