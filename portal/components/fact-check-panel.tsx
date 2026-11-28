import { SearchCheck, BookOpen, Globe } from 'lucide-react';
import { acceptFactCheck, rejectFactCheck, requestFactCheck } from '@/app/actions';
import { Markdown } from '@/components/markdown';
import { Badge, VeracityBadge } from '@/components/ui';
import type { FactCheck } from '@/generated/prisma/client';
import { factCheckSentence } from '@/lib/fact-check-words';
import { Ago } from '@/components/when';

type Check = FactCheck & { reviewedBy: { name: string | null; email: string } | null };
type Evidence = { ref: string; kind: 'kb' | 'web'; title: string; url: string; published?: string | null };

const CONFIDENCE_CLS = { HIGH: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', MEDIUM: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', LOW: 'bg-zinc-500/15' } as const;

/**
 * The agent's fact-check (E128, E196): its verdict, why, and the sources it weighed. A verdict on
 * strong evidence is applied on its own (AI-checked) and editors can confirm or overturn it; a
 * weaker one is proposed and changes nothing until an editor accepts it.
 */
export function FactCheckPanel({ itemId, checks, canDecide, canAsk, checking, showModel = false, targetsEritrea = false }: { itemId: string; checks: Check[]; canDecide: boolean; canAsk: boolean; checking: boolean; showModel?: boolean; targetsEritrea?: boolean }) {
  const [latest, ...earlier] = checks;
  const open = latest?.status === 'PROPOSED';
  return (
    <section id="fact-check" className={`panel scroll-mt-20 p-4 ${open ? 'border-sky-500/50' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><SearchCheck className="h-4 w-4 text-sky-500" />Fact-check</h2>
        {canAsk && !open && (
          <form action={requestFactCheck}><input type="hidden" name="id" value={itemId} /><button className="btn h-8">{checks.length ? 'Ask the agent to check again' : 'Ask the agent to check'}</button></form>
        )}
      </div>
      {checking && !open && <p className="mt-2 text-sm text-muted-foreground">The agent is checking. Its verdict appears here, usually within a minute or two.</p>}
      {!latest && !checking && <p className="mt-2 text-sm text-muted-foreground">No fact-check yet. The agent checks unverified claims on its own; it appears here when done.</p>}
      {latest && <CheckView c={latest} canDecide={canDecide} showModel={showModel} onRecord={targetsEritrea && latest.verdict === 'SUPPORTED'} />}
      {earlier.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="disclosure">Earlier checks ({earlier.length})</summary>
          <div className="mt-3 space-y-4 border-l border-border pl-4">{earlier.map((c) => <CheckView key={c.id} c={c} canDecide={false} showModel={showModel} />)}</div>
        </details>
      )}
    </section>
  );
}

function CheckView({ c, canDecide, showModel, onRecord = false }: { c: Check; canDecide: boolean; showModel: boolean; onRecord?: boolean }) {
  const evidence = (c.evidence ?? []) as Evidence[];
  const who = c.reviewedBy ? (c.reviewedBy.name ?? c.reviewedBy.email) : null;
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-muted-foreground">{c.status === 'APPLIED' ? 'AI-checked' : c.status === 'PROPOSED' ? 'The agent proposes' : 'The agent found'}</span>
        <VeracityBadge v={c.verdict} />
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${CONFIDENCE_CLS[c.confidence]}`}>{factCheckSentence(c.verdict, c.confidence)}</span>
        <span className="text-muted-foreground"><Ago date={c.createdAt} />{showModel && c.model ? ` · ${c.model}` : ''}</span>
        {c.status === 'APPLIED' && <Badge cls="bg-sky-500/15 text-sky-700 dark:text-sky-300">applied on its own</Badge>}
        {c.status === 'ACCEPTED' && <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">{who ? `confirmed by ${who}` : 'accepted'}</Badge>}
        {c.status === 'REJECTED' && <Badge cls="bg-zinc-500/15">{who ? `overruled by ${who}` : 'rejected'}</Badge>}
      </div>
      <div className="mt-2 text-sm"><Markdown>{c.summary}</Markdown></div>
      {onRecord && (c.status === 'APPLIED' || c.status === 'ACCEPTED' || c.status === 'PROPOSED') && (
        <p className="mt-2 rounded-md bg-sky-500/10 p-2 text-xs">Confirmed as said, not as true: this post attacks Eritrea, so the verdict records that the statement or accusation was made. It is answered as a statement on record{c.status === 'PROPOSED' ? ' once accepted' : ''}, and its claims are not marked true.</p>
      )}
      {c.reviewNote && <p className="mt-2 rounded-md bg-muted/50 p-2 text-sm"><span className="font-medium">Editor’s note:</span> {c.reviewNote}</p>}
      <details className="mt-2 text-sm">
        <summary className="disclosure">How the agent reached it</summary>
        <div className="mt-2"><Markdown>{c.reasoning}</Markdown></div>
      </details>
      {evidence.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="disclosure">Sources weighed ({evidence.length})</summary>
          <ul className="mt-2 space-y-1">
            {evidence.map((e) => {
              const Icon = e.kind === 'kb' ? BookOpen : Globe;
              const external = /^https?:\/\//.test(e.url);
              return (
                <li key={e.ref} className="flex items-start gap-2">
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={e.kind === 'kb' ? 'Knowledge base' : 'Web'} />
                  <a className="underline" href={e.url} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{e.title || e.url}</a>
                  {e.published && <span className="text-muted-foreground">· {e.published.slice(0, 10)}</span>}
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {c.status === 'APPLIED' && (canDecide ? (
        <form className="mt-3 space-y-2">
          <input type="hidden" name="id" value={c.id} />
          <input className="input" name="note" placeholder="Note for the team (optional)" maxLength={1000} />
          <div className="flex flex-wrap gap-2">
            <button className="btn h-8" formAction={acceptFactCheck} title="Agree with the verdict: it becomes the team's decision">Confirm</button>
            <button className="btn h-8" formAction={rejectFactCheck} title="The verdict is wrong: the claim is unverified again and goes back to Check">Overturn</button>
          </div>
          <p className="text-xs text-muted-foreground">Already in effect: the post is in the queue its verdict sends it to. Confirm it, or overturn it if it is wrong.</p>
        </form>
      ) : <p className="mt-3 text-xs text-muted-foreground">Applied by the agent on strong evidence; an editor can overturn it.</p>)}
      {c.status === 'PROPOSED' && (canDecide ? (
        <form className="mt-3 space-y-2">
          <input type="hidden" name="id" value={c.id} />
          <input className="input" name="note" placeholder="Note for the team (optional)" maxLength={1000} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary h-8" formAction={acceptFactCheck}>Accept: {c.verdict.toLowerCase()}</button>
            <button className="btn h-8" formAction={rejectFactCheck}>Reject</button>
          </div>
          <p className="text-xs text-muted-foreground">Accepting sets the verdict on this item and its claims; the item then moves to where its labels send it, and the agent drafts a rebuttal if one is due.</p>
        </form>
      ) : <p className="mt-3 text-xs text-muted-foreground">An editor accepts or rejects this.</p>)}
    </div>
  );
}
