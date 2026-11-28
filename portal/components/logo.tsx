import { MARK_PATHS } from '@/lib/brand';

/**
 * The erena mark: a lowercase "e" in the four colors of the Eritrean flag (blue above, green
 * below, the gold wreath as the crossbar, the red triangle as the tail). The shapes live in
 * lib/brand.ts; the canonical file is docs/brand/erena-mark.svg and the favicon app/icon.svg.
 */
function MarkPaths() {
  return <>{MARK_PATHS.map((p) => <path key={p.color} d={p.d} fill={`var(--flag-${p.color})`} />)}</>;
}

export function Logo({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden className={className}>
      <MarkPaths />
    </svg>
  );
}

/**
 * "erena.fyi" as text. With `mark`, the logo stands in for the first "e" ("<mark>rena.fyi").
 * The mark is sized in em so it scales with the font: its ring (40 of 48 units) matches the
 * x-height of Plus Jakarta Sans, and it is lowered so the ring's foot sits on the baseline.
 */
export function Wordmark({ className = '', mark = false }: { className?: string; mark?: boolean }) {
  return (
    <span className={`font-bold tracking-tight ${className}`}>
      {mark ? (
        <>
          <span className="sr-only">e</span>
          <svg viewBox="0 0 48 48" aria-hidden className="inline-block h-[0.74em] w-[0.74em] align-[-0.052em] mr-[-0.02em]">
            <MarkPaths />
          </svg>
        </>
      ) : 'e'}
      rena<span className="text-[var(--flag-green)]">.</span>fyi
    </span>
  );
}
