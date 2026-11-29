'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ClipboardPlus, Calculator } from 'lucide-react';
import { computeCdai, computeDas28Crp } from '@/clinical/scores';
import { cdaiCategory, dasCategory } from '@/clinical/format';
import { ActivityBadge } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';

type Field = { name: string; label: string; unit?: string; min: number; max: number; step?: string; hint?: string };

const ACTIVITY: Field[] = [
  { name: 'tjc28', label: 'Tender joints', unit: 'of 28', min: 0, max: 28 },
  { name: 'sjc28', label: 'Swollen joints', unit: 'of 28', min: 0, max: 28 },
  { name: 'crp', label: 'CRP', unit: 'mg/L', min: 0, max: 300, step: '0.1' },
  { name: 'pga', label: 'Patient global', unit: 'mm, 0–100', min: 0, max: 100 },
  { name: 'ega', label: 'Evaluator global', unit: 'mm, 0–100', min: 0, max: 100, hint: 'for CDAI' },
  { name: 'esr', label: 'ESR', unit: 'mm/h', min: 0, max: 150 },
];
const REPORTED: Field[] = [
  { name: 'haq', label: 'HAQ-DI', unit: '0–3', min: 0, max: 3, step: '0.125' },
  { name: 'pain', label: 'Pain', unit: 'mm, 0–100', min: 0, max: 100 },
];
const LABS: Field[] = [
  { name: 'hb', label: 'Haemoglobin', unit: 'g/L', min: 40, max: 220 },
  { name: 'wbc', label: 'White cells', unit: '10⁹/L', min: 0, max: 50, step: '0.1' },
  { name: 'plt', label: 'Platelets', unit: '10⁹/L', min: 0, max: 1500 },
  { name: 'alt', label: 'ALT', unit: 'µkat/L', min: 0, max: 20, step: '0.01' },
  { name: 'creatinine', label: 'Creatinine', unit: 'µmol/L', min: 10, max: 1500 },
];

/**
 * Record one assessment. DAS28-CRP and CDAI are never typed: they are computed from the components,
 * here as a preview and again on the server (clinical/patients.ts) for what is stored.
 */
export function AssessmentForm({ action, patientId, now, cancelHref }: { action: (fd: FormData) => Promise<void>; patientId: string; now: string; cancelHref: string }) {
  const [v, setV] = useState<Record<string, string>>({});
  const n = (k: string) => (v[k] === undefined || v[k] === '' ? undefined : Number(v[k].replace(',', '.')));
  const [tjc, sjc, crp, pga, ega] = ['tjc28', 'sjc28', 'crp', 'pga', 'ega'].map(n);
  const das = tjc !== undefined && sjc !== undefined && crp !== undefined && pga !== undefined ? computeDas28Crp(tjc, sjc, crp, pga) : null;
  const cdai = tjc !== undefined && sjc !== undefined && pga !== undefined && ega !== undefined ? computeCdai(tjc, sjc, pga, ega) : null;
  const partial = [tjc, sjc, crp, pga].some((x) => x !== undefined) && das === null;

  const input = (f: Field) => (
    <label key={f.name} className="space-y-1 text-sm">
      <span className="flex items-baseline justify-between gap-2"><span>{f.label}</span><span className="text-[11px] text-muted-foreground">{f.unit}{f.hint ? ` · ${f.hint}` : ''}</span></span>
      <input className="input tabular-nums" type="number" inputMode="decimal" name={f.name} min={f.min} max={f.max} step={f.step ?? '1'} value={v[f.name] ?? ''} onChange={(e) => setV((s) => ({ ...s, [f.name]: e.target.value }))} />
    </label>
  );

  return (
    <form action={action} className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <input type="hidden" name="patientId" value={patientId} />
      <div className="panel space-y-6 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm"><span>When</span><input className="input" type="datetime-local" name="occurredAt" required defaultValue={now} max={now} /></label>
          <label className="space-y-1 text-sm"><span>Visit</span>
            <select className="input" name="encounterType" defaultValue="outpatient_rheumatology"><option value="outpatient_rheumatology">Rheumatologist visit</option><option value="nurse_followup">Nurse visit</option></select>
          </label>
        </div>
        <fieldset><legend className="label mb-2">Disease activity</legend><div className="grid gap-3 sm:grid-cols-3">{ACTIVITY.map(input)}</div></fieldset>
        <fieldset><legend className="label mb-2">Patient-reported</legend><div className="grid gap-3 sm:grid-cols-3">{REPORTED.map(input)}</div></fieldset>
        <fieldset><legend className="label mb-2">Safety labs</legend><div className="grid gap-3 sm:grid-cols-3">{LABS.map(input)}</div></fieldset>
        <label className="block space-y-1 text-sm"><span>Visit summary <span className="text-muted-foreground">(optional)</span></span><textarea className="input min-h-20" name="summary" maxLength={500} placeholder="One or two lines, e.g. morning stiffness 30 min, tolerating methotrexate." /></label>
      </div>

      <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
        <div className="panel p-4">
          <div className="label flex items-center gap-1.5"><Calculator className="h-3.5 w-3.5" />Computed</div>
          <div className="mt-3 space-y-3">
            <div><div className="flex items-baseline justify-between"><span className="text-sm">DAS28-CRP</span><span className="text-2xl font-semibold tabular-nums">{das?.toFixed(2) ?? '—'}</span></div>{das !== null && <ActivityBadge category={dasCategory(das)} />}</div>
            <div><div className="flex items-baseline justify-between"><span className="text-sm">CDAI</span><span className="text-2xl font-semibold tabular-nums">{cdai?.toFixed(1) ?? '—'}</span></div>{cdai !== null && <ActivityBadge category={cdaiCategory(cdai)} />}</div>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">{partial ? 'DAS28-CRP needs all four: tender and swollen joints, CRP and patient global.' : 'Computed from the components, never typed. CDAI also needs the evaluator global.'}</p>
        </div>
        <div className="panel p-4 text-xs text-muted-foreground">Saving re-runs the active rules for this patient: flags open or resolve straight away. An entry made in error can be retracted with a reason; it stays in the record, struck through.</div>
        <div className="flex gap-2">
          <SubmitButton className="btn btn-primary flex-1" pendingText="Saving…"><ClipboardPlus className="h-4 w-4" />Save assessment</SubmitButton>
          <Link href={cancelHref} className="btn btn-ghost">Cancel</Link>
        </div>
      </aside>
    </form>
  );
}
