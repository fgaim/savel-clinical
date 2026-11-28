'use client';

import { useActionState, useRef } from 'react';
import { Mail, X } from 'lucide-react';
import { emailBriefTo } from '@/app/actions';
import { SubmitButton } from '@/components/submit-button';

/**
 * "Email this brief": send it to a few people by address, as the subscribers' email with a
 * "<name> sent you this brief" footer. A native dialog: focus, Escape and the backdrop come free.
 */
export function EmailBrief({ briefId, className = 'btn' }: { briefId: string; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action] = useActionState(emailBriefTo, null);
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className={className}>
        <Mail className="h-4 w-4" />Email this brief
      </button>
      <dialog ref={dialog} className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-border bg-background p-0 text-foreground shadow-xl backdrop:bg-black/40" onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
        <form action={action} className="space-y-3 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Email this brief</h2>
              <p className="text-sm text-muted-foreground">They receive the same email subscribers do, with a line saying you sent it.</p>
            </div>
            <button type="button" onClick={() => dialog.current?.close()} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
          <input type="hidden" name="id" value={briefId} />
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">To</span>
            <textarea name="to" rows={3} required className="input w-full" placeholder="name@example.org, another@example.org" aria-describedby="email-brief-help" />
            <span id="email-brief-help" className="block text-xs text-muted-foreground">Up to 10 addresses, separated by commas or new lines.</span>
          </label>
          {state?.error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{state.error}</p>}
          {state?.ok && <p className="rounded-lg bg-primary/10 px-3 py-2 text-sm">Sent to {state.sent} {state.sent === 1 ? 'address' : 'addresses'}.</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className="btn btn-ghost">Close</button>
            <SubmitButton className="btn btn-primary" pendingText="Sending…">Send</SubmitButton>
          </div>
        </form>
      </dialog>
    </>
  );
}
