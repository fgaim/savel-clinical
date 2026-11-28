/** A member's photo, or their initial when they have none. Works in server and client components. */
export function Avatar({ user, size = 32, className = '' }: { user: { name: string | null; email: string; image?: string | null }; size?: number; className?: string }) {
  const initial = (user.name || user.email || '?')[0].toUpperCase();
  // The 24 px thumbnail for compact places, as on Savel; the 128 px image everywhere else.
  const src = user.image ? (size <= 24 ? `${user.image}&size=sm` : user.image) : null;
  return (
    <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 font-semibold text-primary ${className}`} style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.42)) }} aria-hidden>
      {src ? <img src={src} alt="" width={size} height={size} className="block h-full w-full object-cover" /> : initial}
    </span>
  );
}
