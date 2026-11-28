'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { Check, ChevronRight, Link2, Pencil, Share2, Trash2 } from 'lucide-react';
import { deleteChat, renameChat, setChatShared } from '@/app/(app)/chat/actions';
import { copyText } from '@/components/copy-button';
import type { About } from '@/lib/warsay/agent';

const ABOUT_WORD: Record<About['kind'], string> = { item: 'a post', narrative: 'a narrative', actor: 'an actor', brief: 'a brief' };
const ABOUT_HREF: Record<About['kind'], (id: string) => string> = { item: (id) => `/items/${id}`, narrative: (id) => `/narratives/${id}`, actor: (id) => `/entities/${id}`, brief: (id) => `/briefs/${id}` };

/** The chat's title (edited in place, as notebooks' and meetings' are), what it is about, and sharing. */
export function ChatHeader({ id, title, owner, shared, sharedBy, about }: { id: string; title: string; owner: boolean; shared: boolean; sharedBy: string | null; about: About | null }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  const [shown, setShown] = useState(title);
  const [isShared, setIsShared] = useState(shared);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const save = () => {
    setEditing(false);
    const t = value.trim();
    if (!t || t === shown) { setValue(shown); return; }
    setShown(t);
    start(() => renameChat(id, t));
  };
  const toggleShare = () => {
    const next = !isShared;
    setIsShared(next);
    start(async () => {
      await setChatShared(id, next);
      if (next) { await copyText(`${window.location.origin}/chat/${id}`); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    });
  };
  const icon = 'shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50';
  const copyLink = async () => { await copyText(`${window.location.origin}/chat/${id}`); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  return (
    <header className="shrink-0 pt-6 pb-3">
      <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        <Link href="/chat" className="shrink-0 transition-colors hover:text-foreground">Warsay</Link>
        <ChevronRight className="h-4 w-4 shrink-0" />
        {editing ? (
          <input value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { setValue(shown); setEditing(false); } }} aria-label="Chat title" autoFocus className="h-7 w-full max-w-md rounded border border-border bg-background px-2 font-medium text-foreground outline-none focus:ring-1 focus:ring-primary" />
        ) : (
          <span className={`min-w-0 truncate font-medium text-foreground ${owner ? 'cursor-pointer' : ''}`} onClick={owner ? () => setEditing(true) : undefined} title={owner ? `${shown} (click to rename)` : shown}>{shown}</span>
        )}
        {owner && !editing && (
          <>
            <button type="button" className={icon} onClick={() => setEditing(true)} title="Rename" aria-label="Rename"><Pencil className="h-3.5 w-3.5" /></button>
            <button type="button" className={`${icon} ${isShared ? 'text-primary' : ''}`} onClick={toggleShare} disabled={pending} title={isShared ? 'Shared with members: click to stop sharing' : 'Share with members (read only; copies the link)'} aria-label={isShared ? 'Stop sharing' : 'Share'} aria-pressed={isShared}><Share2 className="h-3.5 w-3.5" /></button>
            {isShared && <button type="button" className={icon} onClick={copyLink} title="Copy link" aria-label="Copy link">{copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Link2 className="h-3.5 w-3.5" />}</button>}
            <form action={deleteChat} onSubmit={(e) => { if (!confirm('Delete this chat? This cannot be undone.')) e.preventDefault(); }} className="contents">
              <input type="hidden" name="id" value={id} />
              <button className={`${icon} hover:text-destructive`} title="Delete chat" aria-label="Delete chat"><Trash2 className="h-3.5 w-3.5" /></button>
            </form>
          </>
        )}
      </div>
      {(about || sharedBy || isShared) && (
        <p className="mt-1 text-xs text-muted-foreground">
          {about && <>Started from {ABOUT_WORD[about.kind]} · <Link className="underline hover:text-foreground" href={ABOUT_HREF[about.kind](about.id)}>Open it</Link>{sharedBy || isShared ? ' · ' : ''}</>}
          {sharedBy ? `Shared by ${sharedBy}, read only` : isShared ? (copied ? 'Link copied: any member can read this chat' : 'Shared with members') : ''}
        </p>
      )}
    </header>
  );
}
