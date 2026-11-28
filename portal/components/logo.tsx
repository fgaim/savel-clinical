import { Activity } from 'lucide-react';

export function Logo({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground ${className}`}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <Activity style={{ width: Math.round(size * 0.58), height: Math.round(size * 0.58) }} />
    </span>
  );
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-bold tracking-tight ${className}`}>
      Savel<span className="text-primary">.</span>Clinical
    </span>
  );
}
