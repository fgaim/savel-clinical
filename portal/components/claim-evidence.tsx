import Link from 'next/link';
import { retrieve, passageUrl } from '@/lib/retrieval';
import { Badge } from '@/components/ui';

/** Calibrated on known claims: relevant passages cover ≥ 0.46 of a claim's word weight, noise ≤ 0.39. */
const MIN_MATCH = 0.45;

export type ClaimRow = { text: string; claimId?: string; seen?: number; verdict?: string | null; reviewed?: boolean };

const VERDICT_CLS: Record<string, string> = {
  REFUTED: 'bg-red-500/15 text-red-700 dark:text-red-300',
  MISLEADING: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  SUPPORTED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
};

function Claim({ c, children }: { c: ClaimRow; children?: React.ReactNode }) {
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{c.text}</span>
        {c.verdict && c.verdict !== 'UNVERIFIED' && c.verdict !== 'NOT_A_CLAIM' && <Badge cls={VERDICT_CLS[c.verdict] ?? 'bg-zinc-500/15'}>{c.verdict.toLowerCase()}{c.reviewed ? ' · reviewed' : ''}</Badge>}
        {c.claimId && <Link className="muted text-xs underline" href={`/claims/${c.claimId}`}>seen in {c.seen} item{c.seen === 1 ? '' : 's'}</Link>}
      </div>
      {children}
    </li>
  );
}

/** Without the passages: shown while they load. */
export function ClaimList({ claims }: { claims: ClaimRow[] }) {
  return <ul className="divide-y divide-border text-sm">{claims.map((c, i) => <Claim key={i} c={c}><p className="muted mt-1 text-xs">Looking up the record…</p></Claim>)}</ul>;
}

/**
 * Each claim beside what the knowledge base says about it (E145): the two passages that bear on it
 * most, so an editor sees at a glance whether the record settles it. Retrieval only, no model.
 */
export async function ClaimEvidence({ claims }: { claims: ClaimRow[] }) {
  // Only passages that carry most of the claim's distinctive words: a weak match (a 1950 note on
  // palm fibre for a claim about Assab) would read as evidence when it is not.
  const found = (await Promise.all(claims.map((c) => retrieve(c.text, 3)))).map((ps) => ps.filter((p) => p.match >= MIN_MATCH).slice(0, 2));
  return (
    <ul className="divide-y divide-border text-sm">
      {claims.map((c, i) => (
        <Claim key={i} c={c}>
          {found[i].length ? (
            <ul className="mt-2 space-y-2">
              {found[i].map((p) => {
                const url = passageUrl(p);
                const excerpt = p.text.replace(/\s+/g, ' ').trim();
                return (
                  <li key={p.chunkId} className="rounded-md border-l-2 border-[var(--flag-blue)] bg-[var(--panel-2)] px-3 py-2">
                    <div className="text-xs"><span className="muted">{p.kind.toLowerCase()}</span> · <Link className="underline" href={`/knowledge/${p.documentId}`}>{p.citation ?? p.title}</Link>{p.page ? `, p. ${p.page}` : ''}{url?.startsWith('http') && <> · <a className="underline" href={url} target="_blank" rel="noopener noreferrer">source ↗</a></>}</div>
                    <p className="mt-1 text-[13px] leading-snug">{excerpt.length > 320 ? `${excerpt.slice(0, 320)}…` : excerpt}</p>
                  </li>
                );
              })}
            </ul>
          ) : <p className="muted mt-1 text-xs">Nothing in the knowledge base settles this claim. If it is a recent event, a fact-check looks on the web; <Link className="underline" href="/knowledge">add evidence</Link> if you have a primary source.</p>}
        </Claim>
      ))}
    </ul>
  );
}
