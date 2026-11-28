'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil } from 'lucide-react';
import { updateDraft } from '@/app/actions';
import { MarkdownEditor } from '@/components/markdown-editor';

/**
 * A draft's text, read-only until Edit: the editor then opens in place, in the same box and
 * typography, and Save or Cancel returns to reading. Saving keeps the draft's status (approval
 * is its own button), except that a non-editor's change to approved text goes back for approval.
 * `header` is the card's caption row (status, kind); Edit sits at its right end. `footer` (the
 * card's Approve/Discard row) shows only while reading: Save and Cancel live on the editor's
 * toolbar, so one set of actions is on screen at a time. `children` is the server-rendered
 * text, so the page paints without waiting for the editor.
 */
export function DraftText({ id, body, status, canEdit, backToApproval, header, footer, children }: { id: string; body: string; status: string; canEdit: boolean; backToApproval: boolean; header: ReactNode; footer?: ReactNode; children: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [saving, start] = useTransition();
  const router = useRouter();
  const caption = (
    <div className="mb-2 flex items-start gap-2">
      <div className="min-w-0 flex-1">{header}</div>
      {canEdit && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="-my-0.5 inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2">
          <Pencil className="h-3.5 w-3.5" />Edit
        </button>
      )}
    </div>
  );
  if (!editing) return <>{caption}{children}{footer}</>;
  return (
    <>
      {caption}
      <form
        className="-mx-3 space-y-1.5"
        // Updates after an await need their own transition: then the editor closes only once the
        // refreshed page (with the saved text) is ready, not a moment before.
        action={(fd) => start(async () => { await updateDraft(fd); start(() => { router.refresh(); setEditing(false); }); })}
      >
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="status" value={status} />
        <MarkdownEditor
          name="body"
          initial={body}
          autofocus
          actions={<>
            <button type="button" className="rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
            <button className="btn btn-primary h-7 px-3 text-xs" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </>}
        />
        {backToApproval && <p className="px-3 text-xs text-muted-foreground">Saving a change sends it back to an editor for approval.</p>}
      </form>
    </>
  );
}
