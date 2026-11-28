'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Reply, PenLine, Flag, Repeat2, Languages, CircleDot, Trash2, Loader2, CheckCircle2, type LucideIcon } from 'lucide-react';
import { recordResponse, removeResponse } from '@/app/actions';

import type { Action, ResponseKind } from '@/generated/prisma/client';
import { Ago } from '@/components/when';

/** What a member did about an item, in the words they would use. */
export const RESPONSE_META: Record<ResponseKind, { label: string; did: string; icon: LucideIcon }> = {
  REPLY: { label: 'Replied', did: 'replied', icon: Reply },
  POST: { label: 'Posted my own post or thread', did: 'posted', icon: PenLine },
  REPORT: { label: 'Reported it to the platform', did: 'reported it', icon: Flag },
  SHARE: { label: 'Shared or quoted it', did: 'shared it', icon: Repeat2 },
  TRANSLATION: { label: 'Translated and shared it', did: 'translated it', icon: Languages },
  OTHER: { label: 'Something else', did: 'responded', icon: CircleDot },
};

/** The responses that fit each list, the usual one first. */
export function kindsFor(action: Action | null): ResponseKind[] {
  if (action === 'FLAG') return ['REPORT', 'OTHER'];
  if (action === 'AMPLIFY') return ['SHARE', 'TRANSLATION', 'POST', 'OTHER'];
  return ['REPLY', 'POST', 'TRANSLATION', 'OTHER'];
}

type Response = { id: string; kind: ResponseKind; url: string | null; note: string | null; createdAt: Date; userId: string | null; user: { name: string | null; email: string } | null };

export function ResponseForm({ itemId, action }: { itemId: string; action: Action | null; next?: string }) {
  const kinds = kindsFor(action);
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<{ ok?: boolean; error?: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <form
      action={(fd) => {
        setStatus(null);
        startTransition(async () => {
          const res = await recordResponse(fd);
          if (res.ok) {
            setUrl('');
            setNote('');
            setStatus({ ok: true });
            router.refresh();
          } else {
            setStatus({ error: res.error ?? 'Could not record response.' });
          }
        });
      }}
      className="space-y-2"
    >
      <input type="hidden" name="id" value={itemId} />
      <div className="flex flex-wrap gap-2">
        <select className="input w-auto" name="kind" defaultValue={kinds[0]} disabled={pending} aria-label="What you did">
          {kinds.map((k) => <option key={k} value={k}>{RESPONSE_META[k].label}</option>)}
        </select>
        <input
          className="input min-w-0 flex-1"
          name="url"
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={pending}
          placeholder={action === 'FLAG' ? 'Link to the post you reported (optional)' : 'Link to your post (optional)'}
        />
      </div>
      <input
        className="input"
        name="note"
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        disabled={pending}
        placeholder="Note for the team (optional)"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary h-8" disabled={pending}>
          {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {pending ? 'Recording…' : 'Record my response'}
        </button>
        {status?.ok && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />Response recorded.
          </span>
        )}
        {status?.error && <span className="text-xs text-red-600">{status.error}</span>}
      </div>
    </form>
  );
}

/** One line per response, newest first; you can take back your own. */
export function ResponseList({ responses, me, isAdmin }: { responses: Response[]; me: string; isAdmin: boolean; next?: string }) {
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const router = useRouter();
  if (!responses.length) return null;
  return (
    <ul className="space-y-2 text-sm">
      {responses.map((r) => {
        const m = RESPONSE_META[r.kind];
        const busy = removingId === r.id;
        return (
          <li key={r.id} className={`flex items-start gap-2 ${busy ? 'opacity-50' : ''}`}>
            <m.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0 flex-1">
              <span className="font-medium">{r.user?.name ?? r.user?.email ?? 'A former member'}</span> {m.did}
              {r.url && <> · <a className="underline" href={r.url} target="_blank" rel="noopener noreferrer">link ↗</a></>}
              <span className="text-muted-foreground"> · <Ago date={r.createdAt} /></span>
              {r.note && <p className="text-muted-foreground">{r.note}</p>}
            </div>
            {(r.userId === me || isAdmin) && (
              <form
                action={(fd) => {
                  setRemovingId(r.id);
                  startTransition(async () => {
                    await removeResponse(fd);
                    setRemovingId(null);
                    router.refresh();
                  });
                }}
              >
                <input type="hidden" name="id" value={r.id} />
                <button className="btn btn-ghost h-7 px-2" disabled={busy} title="Remove this response" aria-label="Remove this response">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                </button>
              </form>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** On an approved draft: record that you posted it (one response per member who does). */
export function PostedDraftForm({ itemId, draftId, action }: { itemId: string; draftId: string; action: Action | null; next?: string }) {
  const kind = kindsFor(action)[0];
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<{ ok?: boolean; error?: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <form
      action={(fd) => {
        setStatus(null);
        startTransition(async () => {
          const res = await recordResponse(fd);
          if (res.ok) {
            setUrl('');
            setStatus({ ok: true });
            router.refresh();
          } else {
            setStatus({ error: res.error ?? 'Could not record response.' });
          }
        });
      }}
      className="mt-2 flex flex-wrap items-center gap-2"
    >
      <input type="hidden" name="id" value={itemId} /><input type="hidden" name="draftId" value={draftId} />
      <input type="hidden" name="kind" value={kind} />
      <input
        className="input h-8 min-w-0 flex-1"
        name="url"
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        disabled={pending}
        placeholder={action === 'FLAG' ? 'Link to the post you reported (optional)' : 'Link to your post (optional)'}
      />
      <button className="btn h-8" disabled={pending}>
        {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {pending ? 'Recording…' : action === 'FLAG' ? 'I reported it' : 'I posted it'}
      </button>
      {status?.ok && <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Recorded!</span>}
      {status?.error && <span className="text-xs text-red-600">{status.error}</span>}
    </form>
  );
}
