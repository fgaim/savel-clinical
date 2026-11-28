/**
 * The erena mark as data, shared by the in-app <Logo> (components/logo.tsx) and generated
 * documents (lib/report.ts). The files docs/brand/erena-mark.svg and app/icon.svg carry the same
 * paths; keep them in step.
 *
 * Painted back to front. Each piece has a tongue that runs under its neighbour, inside the ring
 * and clear of its edges, so no seam or fringe shows where two colors meet.
 */
export const FLAG = { green: '#12AD2B', blue: '#4189DD', red: '#EA0437', gold: '#FFC726' } as const;

export const MARK_PATHS: { d: string; color: keyof typeof FLAG }[] = [
  // Gold crossbar across the inner circle; its tongue runs under green and blue.
  { color: 'gold', d: 'M12.686 20 H35.314 A12 12 0 0 1 35.314 28 H12.686 A12 12 0 0 1 12.686 20 Z M9 21 H39 V27 H9 Z' },
  // Blue: from the crossbar's top on the left, over the top, down to its foot on the right.
  { color: 'blue', d: 'M4.404 20 A20 20 0 0 1 24 4 A20 20 0 0 1 43.596 28 H35.314 A12 12 0 0 0 24 12 A12 12 0 0 0 12.686 20 Z M5.5 19 H11.5 V22 H5.5 Z' },
  // Green: from the crossbar's top on the left down to the foot of the bowl.
  { color: 'green', d: 'M4.404 20 A20 20 0 0 0 24 44 V43 L26.5 42.6 V37 L24 37 V36 A12 12 0 0 1 12.686 20 Z' },
  // Red tail: from the foot of the bowl, where it meets green on a vertical line, to the opening.
  { color: 'red', d: 'M24 44 A20 20 0 0 0 39.321 36.856 L33.193 31.713 A12 12 0 0 1 24 36 Z' },
];

/** The mark as a standalone SVG string (hex colors), for HTML and PDF documents. */
export function markSvg(size: number, attrs = ''): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48" ${attrs}>${MARK_PATHS.map((p) => `<path d="${p.d}" fill="${FLAG[p.color]}"/>`).join('')}</svg>`;
}
