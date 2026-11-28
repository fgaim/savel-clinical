/**
 * Warsay's mark: the flag's green, red and blue around a gold W, on erena's night blue. Small, so it
 * marks Warsay's turns in a conversation without competing with the words.
 */
export function WarsayMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} role="img" aria-label="Warsay">
      <circle cx="16" cy="16" r="16" fill="#0b1f3a" />
      <path d="M16 2 A14 14 0 0 1 28.1 9" stroke="var(--flag-green, #12ad2b)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <path d="M28.9 12.5 A14 14 0 0 1 21 29" stroke="var(--flag-red, #ea0437)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <path d="M17.5 29.9 A14 14 0 0 1 3.3 10" stroke="var(--flag-blue, #4189dd)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <path d="M9 11 L12 22 L16 14.5 L20 22 L23 11" stroke="#ffc726" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
