/** A person's photo, or their initials when they have none (honorifics such as "Dr." skipped). Works in server and client components. */
export function Avatar({ user, size = 32, className = '' }: { user: { name: string | null; email: string; image?: string | null }; size?: number; className?: string }) {
  const words = (user.name || user.email || '?').replace(/^(dr|prof|rn)\.?\s+/i, '').split(/\s+/).filter(Boolean);
  const initial = ((words[0]?.[0] ?? '?') + (words.length > 1 ? words.at(-1)![0] : '')).toUpperCase();
  // The 24 px thumbnail for compact places, as on Savel; the 128 px image everywhere else.
  const src = user.image ? (size <= 24 ? `${user.image}&size=sm` : user.image) : null;
  return (
    <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 font-semibold text-primary ${className}`} style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.36)) }} aria-hidden>
      {src ? <img src={src} alt="" width={size} height={size} className="block h-full w-full object-cover" /> : initial}
    </span>
  );
}
