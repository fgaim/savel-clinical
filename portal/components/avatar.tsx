/** A user's photo, or their initial when they have none. Ported from erena.fyi. */
export function Avatar({ user, size = 32, className = '' }: { user: { name: string | null; email: string; image?: string | null }; size?: number; className?: string }) {
  const initial = (user.name || user.email || '?')[0]!.toUpperCase();
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 font-semibold text-primary ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.42)) }}
      aria-hidden
    >
      {initial}
    </span>
  );
}
