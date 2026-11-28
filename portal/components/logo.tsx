import { useId } from 'react';
import { BRAND, MARK_PATH } from '@/lib/brand';

/** The Savel Clinical mark (lib/brand.ts): Savel's connected nodes in the clinical gradient. */
export function Logo({ size = 28, className = '' }: { size?: number; className?: string }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden className={className}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={BRAND.from} />
          <stop offset="1" stopColor={BRAND.to} />
        </linearGradient>
      </defs>
      <path fill={`url(#${id})`} d={MARK_PATH} />
    </svg>
  );
}

/** "Savel Clinical" as text: Savel in the foreground colour, Clinical in the brand gradient. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-bold tracking-tight ${className}`}>
      Savel{' '}
      <span className="bg-gradient-to-r from-teal-500 to-sky-500 bg-clip-text text-transparent">Clinical</span>
    </span>
  );
}
