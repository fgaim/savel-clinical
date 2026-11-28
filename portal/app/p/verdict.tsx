import type { Veracity } from '@/generated/prisma/client';

const V: Record<string, [string, string]> = {
  REFUTED: ['False', 'bg-red-600 text-white'],
  MISLEADING: ['Misleading', 'bg-amber-500 text-black'],
  SUPPORTED: ['True', 'bg-emerald-600 text-white'],
  UNVERIFIED: ['Unproven', 'bg-zinc-500 text-white'],
};

export function Verdict({ v }: { v: Veracity | null }) {
  if (!v || !V[v]) return null;
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-bold tracking-wide uppercase ${V[v][1]}`}>{V[v][0]}</span>;
}
