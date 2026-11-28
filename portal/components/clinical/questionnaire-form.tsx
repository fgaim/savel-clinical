'use client';

import { useState } from 'react';
import { SubmitButton } from '@/components/submit-button';

type Item = { id: string; text: string; sv: string; kind: 'scale4' | 'vas' | 'yesno' | 'number'; max?: number };

/** A patient questionnaire: four-step answers as large tappable choices, 0–100 sliders with their value shown. Phone first. */
export function QuestionnaireForm({ kind, items, scale, locale, labels, action }: {
  kind: string; items: Item[]; scale: string[]; locale: 'en' | 'sv';
  labels: { submit: string; note: string; none: string; worst: string; yes: string; no: string };
  action: (fd: FormData) => Promise<void>;
}) {
  const [vas, setVas] = useState<Record<string, number>>(Object.fromEntries(items.filter((i) => i.kind === 'vas').map((i) => [i.id, 50])));
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="kind" value={kind} />
      {items.map((it, n) => (
        <fieldset key={it.id} className="panel p-4">
          <legend className="sr-only">{locale === 'sv' ? it.sv : it.text}</legend>
          <div className="mb-3 flex gap-2 text-sm font-medium"><span className="text-muted-foreground tabular-nums">{n + 1}.</span>{locale === 'sv' ? it.sv : it.text}</div>
          {it.kind === 'scale4' && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {scale.map((s, v) => (
                <label key={v} className="cursor-pointer">
                  <input type="radio" name={`q_${it.id}`} value={v} required className="peer sr-only" />
                  <span className="flex h-full items-center justify-center rounded-lg border border-border px-2 py-2.5 text-center text-xs transition-colors peer-checked:border-primary peer-checked:bg-primary/10 peer-checked:font-medium peer-checked:text-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring hover:bg-muted">{s}</span>
                </label>
              ))}
            </div>
          )}
          {it.kind === 'vas' && (
            <div>
              <input type="range" name={`q_${it.id}`} min={0} max={100} value={vas[it.id]} onChange={(e) => setVas({ ...vas, [it.id]: Number(e.target.value) })} className="w-full accent-[var(--primary)]" aria-label={it.text} />
              <div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>0 · {labels.none}</span><span className="text-base font-semibold text-foreground tabular-nums">{vas[it.id]}</span><span>100 · {labels.worst}</span></div>
            </div>
          )}
          {it.kind === 'yesno' && (
            <div className="grid grid-cols-2 gap-2">
              {[[1, labels.yes], [0, labels.no]].map(([v, l]) => (
                <label key={String(v)} className="cursor-pointer"><input type="radio" name={`q_${it.id}`} value={String(v)} required className="peer sr-only" /><span className="flex items-center justify-center rounded-lg border border-border py-2.5 text-sm transition-colors peer-checked:border-primary peer-checked:bg-primary/10 peer-checked:font-medium peer-checked:text-primary hover:bg-muted">{l}</span></label>
              ))}
            </div>
          )}
          {it.kind === 'number' && <input type="number" name={`q_${it.id}`} min={0} max={it.max} required inputMode="numeric" className="input h-11 w-32 text-lg tabular-nums" />}
        </fieldset>
      ))}
      <label className="block text-sm"><span className="font-medium">{labels.note}</span><textarea name="note" rows={3} maxLength={1000} className="input mt-1" /></label>
      <SubmitButton className="btn btn-primary h-11 w-full sm:w-auto" pendingText="…">{labels.submit}</SubmitButton>
    </form>
  );
}
