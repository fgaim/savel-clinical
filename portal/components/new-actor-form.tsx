'use client';

import Link from 'next/link';
import { useActionState, useState, startTransition } from 'react';
import { Loader2, UserPlus } from 'lucide-react';
import { createEntity, type NewActorResult } from '@/app/actions';

const KINDS: [string, string, string][] = [
  ['PERSON', 'Person', 'Someone who posts or speaks under their own name: a journalist, official, activist or commentator.'],
  ['ORGANIZATION', 'Organization', 'A government body, party, NGO, think tank or company.'],
  ['OUTLET', 'Outlet', 'A news site, TV or radio station, or media channel.'],
  ['ACCOUNT', 'Account', 'A public account with no publicly stated identity behind it. We never guess who runs it.'],
];

/**
 * Add an actor. Submits without resetting the form, so a name clash or a bad link can be fixed
 * in place instead of typing everything again.
 */
export function NewActorForm() {
  const [state, dispatch, pending] = useActionState<NewActorResult, FormData>(createEntity, null);
  const [kind, setKind] = useState('PERSON');
  const isAccount = kind === 'ACCOUNT';
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => dispatch(fd)); }}>
      <fieldset>
        <legend className="label mb-1">Kind</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {KINDS.map(([v, label, hint]) => (
            <label key={v} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${kind === v ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/40'}`}>
              <input type="radio" name="kind" value={v} checked={kind === v} onChange={() => setKind(v)} className="mt-0.5" />
              <span><span className="block font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="label block">{isAccount ? 'Account name, as shown on its profile' : 'Name, as they publicly state it'}<input className="input mt-1" name="displayName" required minLength={2} maxLength={200} /></label>
      <label className="label block">Also known as<textarea className="input mt-1" name="aliases" rows={2} placeholder="One per line: other spellings, the name in Tigrinya or Amharic…" /></label>
      <label className="label block">Accounts and profile links
        <textarea className="input mt-1" name="accounts" rows={3} placeholder={'https://x.com/name\nhttps://youtube.com/@channel'} />
        <span className="mt-1 block text-xs font-normal text-muted-foreground">One per line. Posts already collected from these accounts are attached right away, and future ones automatically.</span>
      </label>
      {!isAccount && (
        <label className="label block">Where they say these accounts are theirs
          <input className="input mt-1" name="evidenceUrl" type="url" placeholder="https://their-website.org/about" />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">Needed when you add accounts: their website, a verified profile, or a post of their own. We never link an account to someone on a guess.</span>
        </label>
      )}
      {!isAccount && <label className="label block">Stated affiliation<input className="input mt-1" name="statedAffiliation" placeholder="As they describe it themselves" /></label>}
      <label className="label block">Public bio<textarea className="input mt-1" name="publicBio" rows={3} placeholder="Only what they say about themselves in public. No private details." /></label>

      {state?.error && <p className="rounded-lg border border-red-500/40 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300" role="alert">{state.error}</p>}
      {state?.existing && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm" role="alert">
          This looks like an actor we already have: <Link className="font-medium underline" href={`/entities/${state.existing.id}`}>{state.existing.name}</Link> {state.existing.why}. Open it to add what is missing instead.
        </p>
      )}
      <button className="btn btn-primary" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}{pending ? 'Adding…' : 'Add actor'}</button>
    </form>
  );
}
