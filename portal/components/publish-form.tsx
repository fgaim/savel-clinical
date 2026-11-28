import { publishDraft } from '@/app/actions';
import type { Draft } from '@/generated/prisma/client';

/** Shown on approved drafts for editors: publish to the public site. */
export function PublishForm({ d, claimText }: { d: Draft; claimText?: string | null }) {
  if (d.status !== 'APPROVED' || !['ARTICLE', 'REBUTTAL_THREAD', 'SHORT_REPLY'].includes(d.kind)) return null;
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-medium text-[var(--color-brand)]">Publish as a public fact-check</summary>
      <form action={publishDraft} className="mt-2 space-y-2">
        <input type="hidden" name="draftId" value={d.id} />
        <input className="input" name="title" required minLength={8} placeholder="Headline, e.g. “No, Assab was never Ethiopian territory”" />
        <textarea className="input" name="summary" required minLength={20} rows={2} placeholder="One- or two-sentence summary of the finding" />
        <input className="input" name="claimText" defaultValue={claimText ?? ''} placeholder="The claim being checked" />
        <select className="input" name="verdict" defaultValue="REFUTED">
          <option value="REFUTED">False</option><option value="MISLEADING">Misleading</option><option value="SUPPORTED">True</option><option value="UNVERIFIED">Unproven</option><option value="">No verdict (article)</option>
        </select>
        <p className="muted text-xs">Two-person rule: the person who approved this draft cannot publish it. Published fact-checks also become evidence in the knowledge base.</p>
        <button className="btn btn-primary">Publish</button>
      </form>
    </details>
  );
}
