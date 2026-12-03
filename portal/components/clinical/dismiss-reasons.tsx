'use client';

import { useState } from 'react';
import { DISMISS_REASONS } from '@/clinical/dismissal';

/** The reason list and note of the Dismiss form; the note becomes required when "Other" is chosen. */
export function DismissReasons() {
  const [code, setCode] = useState('');
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Why is this flag not for action?</legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {DISMISS_REASONS.map((r) => (
            <label key={r.code} className="flex cursor-pointer items-start gap-2 rounded-md border border-border px-2.5 py-1.5 text-sm hover:bg-muted/50 has-[:checked]:border-primary/50 has-[:checked]:bg-primary/5">
              <input type="radio" name="reasonCode" value={r.code} required className="mt-1" onChange={() => setCode(r.code)} />
              <span><span className="block">{r.label}</span><span className="block text-xs text-muted-foreground">{r.hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <input name="reason" maxLength={500} required={code === 'other'} minLength={code === 'other' ? 3 : undefined} aria-label="Note"
        placeholder={code === 'other' ? 'Note (required for Other)' : 'Note (optional), e.g. tapering discussed, patient prefers to wait until after summer'} className="input h-9 w-full" />
    </>
  );
}
