import Link from 'next/link';
import { Markdown } from '@/components/markdown';
import { Badge } from '@/components/ui';
import { CopyButton } from '@/components/copy-button';
import { toPostText } from '@/lib/plain-text';
import { DraftText } from '@/components/draft-text';
import { SubmitButton } from '@/components/submit-button';
import { redraft, updateDraft } from '@/app/actions';
import { Check, Trash2, RotateCcw, Wand2 } from 'lucide-react';
import { LANGUAGES, TONES } from '@/lib/draft-options';
import type { Draft } from '@/generated/prisma/client';
import { Ago } from '@/components/when';
import { ListenButton } from '@/components/listen-button';
import { speaksDraft } from '@/lib/speech';

type Evidence = { ref: string; documentId: string; title: string; citation: string | null; url: string | null; page: number | null; kind: string };
type Report = { checked: boolean; factual: number; supported: number; unsupported: { sentence: string; note: string }[]; error?: string; skipped?: string; pending?: boolean };

const STATUS_CLS: Record<string, string> = {
  DRAFT: 'bg-zinc-500/15',
  APPROVED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  USED: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  DISCARDED: 'bg-zinc-500/10 muted',
};
/** USED is stored as such; members see it as posted (they post approved drafts on other platforms). */
export const DRAFT_STATUS_LABEL: Record<string, string> = { DRAFT: 'draft', APPROVED: 'approved', USED: 'posted', DISCARDED: 'discarded' };

const KIND_LABEL: Record<string, string> = { SHORT_REPLY: 'short reply', REBUTTAL_THREAD: 'rebuttal thread', ARTICLE: 'article', PLATFORM_REPORT: 'platform report', SHARE_POST: 'share post', LETTER_TO_EDITOR: 'letter to the editor', ACADEMIC_RESPONSE: 'academic response', TRANSLATION: 'summary translation' };

/**
 * One draft. `editable`: members can edit the text in place. `canApprove`: editors also get
 * Approve. `showModel`: the model that wrote it (admins only; members do not need it).
 */
export function DraftCard({ d, children, editable = false, canApprove = false, showModel = false, next }: { d: Draft; children?: React.ReactNode; editable?: boolean; canApprove?: boolean; showModel?: boolean; next?: string }) {
  const evidence = (d.evidence ?? []) as Evidence[];
  const report = d.verifierReport as Report | null;
  const header = (
    <div className="muted flex flex-wrap items-center gap-2 text-xs">
      <Badge cls={STATUS_CLS[d.status]}>{DRAFT_STATUS_LABEL[d.status]}</Badge>
      <span>{KIND_LABEL[d.kind] ?? d.kind.toLowerCase()}{d.kind === 'TRANSLATION' ? ` · ${LANGUAGES[d.lang as keyof typeof LANGUAGES] ?? d.lang}` : ''}{d.tone ? ` · ${(TONES[d.tone as keyof typeof TONES] ?? d.tone).toLowerCase()}` : ''}{showModel && d.model ? ` · ${d.model}` : ''} · <Ago date={d.createdAt} /></span>
      {d.instruction && <span className="italic" title="What the redraft was asked to do">“{d.instruction.length > 80 ? `${d.instruction.slice(0, 80)}…` : d.instruction}”</span>}
      {report?.checked && (
        <Badge cls={report.unsupported.length ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}>
          {report.supported}/{report.factual} factual sentences supported
        </Badge>
      )}
      {report?.pending && <Badge cls="bg-zinc-500/15">checking citations…</Badge>}
      {report && !report.checked && !report.skipped && !report.pending && <Badge cls="bg-zinc-500/15">not verified</Badge>}
      {d.usedUrl && <a className="underline" href={d.usedUrl} target="_blank" rel="noopener noreferrer">posted ↗</a>}
      {/* Hear it before approving or posting it (E186). English only: Phonon speaks English. */}
      {speaksDraft(d.lang) && d.status !== 'DISCARDED' && (
        <span className="ml-auto"><ListenButton audio={`/api/drafts/${d.id}/audio`} title={`${KIND_LABEL[d.kind] ?? 'Draft'} read aloud`} subtitle={`Draft · ${d.id}`} href={`/items/${d.itemId}`} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground" /></span>
      )}
    </div>
  );
  const actions = editable && (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {canApprove && d.status === 'DRAFT' && <StatusButton id={d.id} to="APPROVED" primary icon={<Check className="h-4 w-4" />} title="Approve this text: any member can then post it">Approve</StatusButton>}
      {d.status === 'DRAFT' && <StatusButton id={d.id} to="DISCARDED" icon={<Trash2 className="h-4 w-4" />} title="Not worth using">Discard</StatusButton>}
      {d.status === 'DISCARDED' && <StatusButton id={d.id} to="DRAFT" icon={<RotateCcw className="h-4 w-4" />} title="Bring it back as a draft">Restore</StatusButton>}
      {!canApprove && d.status === 'DRAFT' && <span className="text-xs text-muted-foreground">An editor approves it before it is posted.</span>}
    </div>
  );
  return (
    <div className={`rounded-lg border border-[var(--border)] p-3 ${d.status === 'DISCARDED' ? 'opacity-60' : ''}`}>
      {editable && d.status !== 'DISCARDED'
        ? <DraftText id={d.id} body={d.body} status={d.status} canEdit backToApproval={!canApprove && (d.status === 'APPROVED' || d.status === 'USED')} header={header} footer={actions}><Markdown>{d.body}</Markdown></DraftText>
        : <><div className="mb-2">{header}</div><Markdown>{d.body}</Markdown>{actions}</>}
      {(d.status === 'APPROVED' || d.status === 'USED') && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-primary/5 p-2 text-sm">
          <CopyButton text={toPostText(d.body)} label="Copy to post" />
          <span className="muted text-xs">{d.status === 'APPROVED'
            ? 'Approved and ready. Copy it, post it where it is needed (a reply, a thread, a report form), then record it here.'
            : 'Posted by a member already. More voices help: post it too, then record it.'}</span>
        </div>
      )}
      {report?.unsupported?.length ? (
        <div className="mt-3 rounded-md bg-amber-500/10 p-2 text-sm">
          <div className="font-medium">Verifier: check these before use</div>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {report.unsupported.map((u, i) => <li key={i}><span className="italic">“{u.sentence}”</span> <span className="muted">· {u.note}</span></li>)}
          </ul>
        </div>
      ) : null}
      {evidence.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="disclosure">Evidence available ({evidence.length})</summary>
          <ul className="mt-2 space-y-1">
            {evidence.map((e) => (
              <li key={e.ref}>
                <span className="muted">{e.kind.toLowerCase().replace('_', ' ')}</span> · {e.documentId ? <Link className="underline" href={`/knowledge/${e.documentId}`}>{e.citation ?? e.title}</Link> : <span>{e.citation ?? e.title}</span>}{e.page ? `, p. ${e.page}` : ''}
                {e.url?.startsWith('http') && <> · <a className="underline" href={e.url} target="_blank" rel="noopener noreferrer">source ↗</a></>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {editable && d.status !== 'DISCARDED' && (
        <details className="mt-3 text-sm">
          <summary className="disclosure"><Wand2 className="mr-1 inline h-3.5 w-3.5" />Redraft as…</summary>
          <form action={redraft} className="mt-2 space-y-2">
            <input type="hidden" name="id" value={d.id} />
            {next && <input type="hidden" name="next" value={next} />}
            <div className="flex flex-wrap gap-3">
              {Object.entries(TONES).map(([k, label]) => <label key={k} className="flex items-center gap-1.5"><input type="radio" name="tone" value={k} />{label}</label>)}
            </div>
            <input name="instruction" maxLength={600} className="input h-9 w-full" placeholder="Optional instruction, e.g. “shorter, lead with the EEBC decision”" />
            <SubmitButton className="btn h-8" pendingText="Queueing…">Redraft</SubmitButton>
            <span className="muted ml-2 text-xs">A new draft from the same evidence; this one stays.</span>
          </form>
        </details>
      )}
      {children}
    </div>
  );
}

function StatusButton({ id, to, primary = false, icon, title, children }: { id: string; to: string; primary?: boolean; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  const pendingLabel = to === 'APPROVED' ? 'Approving…' : to === 'DISCARDED' ? 'Discarding…' : 'Restoring…';
  return (
    <form action={updateDraft}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={to} />
      <SubmitButton className={`btn h-8 ${primary ? 'btn-primary' : 'btn-ghost'}`} title={title} pendingText={pendingLabel}>{icon}{children}</SubmitButton>
    </form>
  );
}
