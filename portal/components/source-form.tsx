'use client';

import { useActionState, useRef, startTransition } from 'react';
import { FlaskConical, Loader2, Save, ExternalLink } from 'lucide-react';
import { testSource, type SourceTest } from '@/app/actions';
import { SubmitButton } from '@/components/submit-button';
import { KIND_META, SOURCE_CATEGORIES, type SourceKind } from '@/lib/source-kinds';

export type SourceFormValues = {
  name: string; category: string; tier: number; main: string; query: string; timeRange: string; prefilter: boolean;
  maxItems: number; maxAgeDays: number; intervalMinutes: number;
};

const EVERY: [number, string][] = [[30, 'Every 30 minutes'], [60, 'Every hour'], [120, 'Every 2 hours'], [180, 'Every 3 hours'], [240, 'Every 4 hours'], [360, 'Every 6 hours'], [720, 'Every 12 hours'], [1440, 'Once a day'], [10_080, 'Once a week']];
const TIER: [number, string][] = [[1, '1: primary, high signal'], [2, '2: strong'], [3, '3: broad or noisy']];

/**
 * Add or edit a source. "Test" fetches with what is on the form, without saving or collecting,
 * and does not submit the form, so nothing typed is lost.
 */
export function SourceForm({ kind, id, values, action, create, preset }: {
  kind: SourceKind; id?: string; values: SourceFormValues; action: (f: FormData) => Promise<void>; create?: boolean;
  /** A friendlier way into a kind, such as a YouTube channel added by its link as a news feed. */
  preset?: { key: string; label: string; hint: string; placeholder: string };
}) {
  const meta = preset ? { ...KIND_META[kind], hint: preset.hint, main: { ...KIND_META[kind].main, label: preset.label, placeholder: preset.placeholder } } : KIND_META[kind];
  const form = useRef<HTMLFormElement>(null);
  const [test, runTest, testing] = useActionState<SourceTest, FormData>(testSource, null);
  // Keep the interval the source already has, even if it is not one of the usual choices.
  const every = EVERY.some(([m]) => m === values.intervalMinutes) ? EVERY : [...EVERY, [values.intervalMinutes, `Every ${values.intervalMinutes} minutes`] as [number, string]].sort((a, b) => a[0] - b[0]);
  return (
    <form ref={form} action={action} className="space-y-4">
      <input type="hidden" name="kind" value={kind} />
      {id && <input type="hidden" name="id" value={id} />}
      {preset && <input type="hidden" name="for" value={preset.key} />}
      <label className="label block">Name<input className="input mt-1" name="name" required minLength={2} maxLength={120} defaultValue={values.name} placeholder="Shown in lists and on every post it brings in" /></label>
      <label className="label block">{meta.main.label}
        {meta.main.key === 'pages'
          ? <textarea className="input mt-1" name="main" rows={5} required defaultValue={values.main} placeholder={meta.main.placeholder} />
          : <input className="input mt-1" name="main" required type={meta.main.key === 'url' && !preset ? 'url' : 'text'} defaultValue={values.main} placeholder={meta.main.placeholder} />}
        <span className="mt-1 block text-xs font-normal text-muted-foreground">{meta.hint}</span>
      </label>
      {kind === 'reddit' && <label className="label block">Only posts matching (optional)<input className="input mt-1" name="query" defaultValue={values.query} placeholder="Eritrea" /></label>}
      {kind === 'searxng' && (
        <label className="label block">Look back<select className="input mt-1" name="timeRange" defaultValue={values.timeRange || 'day'}><option value="day">The past day</option><option value="week">The past week</option><option value="month">The past month</option></select></label>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="label block">Category<select className="input mt-1" name="category" defaultValue={values.category}>{SOURCE_CATEGORIES.map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select></label>
        <label className="label block">Signal tier<select className="input mt-1" name="tier" defaultValue={values.tier}>{TIER.map(([t, l]) => <option key={t} value={t}>{l}</option>)}</select></label>
        <label className="label block">How often<select className="input mt-1" name="intervalMinutes" defaultValue={values.intervalMinutes}>{every.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select></label>
        <label className="label block">Ignore posts older than<span className="mt-1 flex items-center gap-2"><input className="input w-24" name="maxAgeDays" type="number" min={1} max={60} required defaultValue={values.maxAgeDays} /><span className="text-sm font-normal">days</span></span></label>
        <label className="label block">At most<span className="mt-1 flex items-center gap-2"><input className="input w-24" name="maxItems" type="number" min={1} max={500} required defaultValue={values.maxItems} /><span className="text-sm font-normal">posts a run</span></span></label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="prefilter" defaultChecked={values.prefilter} className="mt-0.5" />
        <span>Only keep posts that mention Eritrea<span className="block text-xs text-muted-foreground">For broad sources, such as a general news site. Posts that never mention Eritrea in any monitored language skip triage.</span></span>
      </label>
      {create && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="enabled" defaultChecked className="mt-0.5" />
          <span>Start collecting right away<span className="block text-xs text-muted-foreground">Leave it off to add the source now and turn it on later.</span></span>
        </label>
      )}

      {test && (
        <div className={`rounded-lg border p-3 text-sm ${test.ok ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-red-500/40 bg-red-500/5'}`} role="status">
          {test.ok
            ? <p><span className="font-medium">Works.</span> Found {test.found} post{test.found === 1 ? '' : 's'}; {test.relevant} mention Eritrea. Nothing was saved or collected.</p>
            : <p><span className="font-medium">Did not work.</span> {test.error}</p>}
          {test.samples.length > 0 && (
            <ul className="mt-2 space-y-1">
              {test.samples.map((s) => <li key={s.url} className="truncate"><a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 hover:underline"><ExternalLink className="h-3 w-3 shrink-0" /><span className="truncate">{s.title}</span></a></li>)}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <SubmitButton className="btn btn-primary" pendingText={create ? 'Adding…' : 'Saving…'}><Save className="h-4 w-4" />{create ? 'Add source' : 'Save'}</SubmitButton>
        <button type="button" className="btn" disabled={testing} onClick={() => form.current && form.current.reportValidity() && startTransition(() => runTest(new FormData(form.current!)))}>
          {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}{testing ? 'Testing… (search sources can take a minute)' : 'Test'}
        </button>
      </div>
    </form>
  );
}
