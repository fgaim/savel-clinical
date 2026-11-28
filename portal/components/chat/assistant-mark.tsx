/**
 * The assistant's mark: Savel Clinical's connected nodes, white on the brand gradient. Small, so it
 * marks the assistant's turns in a conversation without competing with the words.
 */
export function AssistantMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} role="img" aria-label="Assistant">
      <defs>
        <linearGradient id="am-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#14B8A6" /><stop offset="1" stopColor="#0EA5E9" /></linearGradient>
      </defs>
      <circle cx="16" cy="16" r="16" fill="url(#am-g)" />
      <g transform="translate(7.2 7.2) scale(0.0344)" fill="#fff">
        <path d="M418.4 157.9c35.3-8.3 61.6-40 61.6-77.9c0-44.2-35.8-80-80-80c-43.4 0-78.7 34.5-80 77.5L136.2 151.1C121.7 136.8 101.9 128 80 128c-44.2 0-80 35.8-80 80s35.8 80 80 80c12.2 0 23.8-2.7 34.1-7.6L259.7 407.8c-2.4 7.6-3.7 15.8-3.7 24.2c0 44.2 35.8 80 80 80s80-35.8 80-80c0-27.7-14-52.1-35.4-66.4l37.8-207.7zM156.3 232.2c2.2-6.9 3.5-14.2 3.7-21.7l183.8-73.5c3.6 3.5 7.4 6.7 11.6 9.5L317.6 354.1c-5.5 1.3-10.8 3.1-15.8 5.5L156.3 232.2z" />
      </g>
    </svg>
  );
}
