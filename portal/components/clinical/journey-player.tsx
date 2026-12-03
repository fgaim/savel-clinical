'use client';

/**
 * Journey replay player: steps a patient's past year week by week. The record fills in as data
 * arrives, flags open and close on the day the nightly rule run would have raised them, and each
 * flag shows its lead time to the next rheumatologist visit. Space plays or pauses, arrows step.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Play, Pause, SkipBack, SkipForward, RotateCcw, Stethoscope, Activity, TestTube, ClipboardList, ShieldCheck, Pill, FileText, CalendarClock, Flag, CheckCircle2, type LucideIcon } from 'lucide-react';
import { PatientTimeline, type TimelineData } from '@/components/clinical/patient-timeline';
import type { Journey, JourneyEpisode, JourneyEventKind } from '@/clinical/journey';

const DAY = 86_400_000;
const SPEEDS = [{ label: '1×', ms: 1100 }, { label: '2×', ms: 550 }, { label: '4×', ms: 250 }];
const KIND_ICON: Record<JourneyEventKind, LucideIcon> = { visit: Stethoscope, assessment: Activity, lab: TestTube, pro: ClipboardList, safety: ShieldCheck, medication: Pill, note: FileText };
const SEV = { RED: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30', AMBER: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30' };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

function visitLine(e: JourneyEpisode, t: number) {
  if (e.carried) return 'Already open when this period begins.';
  const at = (iso: string) => new Date(iso).getTime();
  if (!e.nextVisit) return 'No rheumatologist visit booked after it opened.';
  const v = new Date(e.nextVisit).getTime();
  if (e.leadDays === 0) return `Opened at the visit on ${day(e.nextVisit)}, from that visit’s data.`;
  if (e.closed && at(e.closed) <= t && at(e.closed) < v) return `Raised ${days(e.leadDays!)} before the visit on ${day(e.nextVisit)}, and resolved on ${day(e.closed)}, before it.`;
  if (v > t) return `Ready for the visit on ${day(e.nextVisit)}: in ${days(Math.ceil((v - t) / DAY))}, raised ${days(e.leadDays!)} ahead.`;
  return `Raised ${days(e.leadDays!)} before the visit on ${day(e.nextVisit)}.`;
}
function truthLine(e: JourneyEpisode) {
  if (!e.truthOnset || e.detectDays == null) return null;
  const d = e.detectDays;
  return `Simulation: condition began ${day(e.truthOnset)}; ${d === 0 ? 'flagged the same day' : d > 0 ? `flagged ${days(d)} later` : `flagged ${days(-d)} before the simulated onset`}.`;
}

export function JourneyPlayer({ journey: j, focusRule }: { journey: Journey; focusRule?: string }) {
  const steps = j.steps;
  const stepOf = useCallback((iso: string) => { const k = steps.findIndex((s) => s >= iso); return k === -1 ? steps.length - 1 : k; }, [steps]);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [pauseOnFlag, setPauseOnFlag] = useState(true);

  const t = new Date(steps[i]!).getTime();
  const prev = i > 0 ? new Date(steps[i - 1]!).getTime() : new Date(j.start).getTime() - 1;
  const at = (iso: string) => new Date(iso).getTime();
  const opened = j.episodes.filter((e) => at(e.opened) <= t);
  // Open at any point this week: a flag that opened and resolved within the week still shows.
  const openNow = opened.filter((e) => !e.closed || at(e.closed) > prev);
  const resolved = (e: JourneyEpisode) => !!e.closed && at(e.closed) <= t;
  const isNew = (e: JourneyEpisode) => !e.carried && at(e.opened) > prev && at(e.opened) <= t;
  const recent = j.events.filter((e) => at(e.t) <= t).slice(-14).reverse();
  const nextVisit = j.visits.find((v) => at(v) > t);

  // Play: advance a week per tick; pause at the end, and (optionally) when a flag opens.
  useEffect(() => {
    if (!playing || i >= steps.length - 1) return;
    const h = setTimeout(() => {
      const n = i + 1;
      setI(n);
      const lo = new Date(steps[i]!).getTime(), hi = new Date(steps[n]!).getTime();
      if (n >= steps.length - 1 || (pauseOnFlag && j.episodes.some((e) => at(e.opened) > lo && at(e.opened) <= hi))) setPlaying(false);
    }, SPEEDS[speed]!.ms);
    return () => clearTimeout(h);
  }, [playing, i, speed, pauseOnFlag, steps, j.episodes]);

  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      if ((ev.target as HTMLElement)?.closest('input, textarea, select')) return;
      if (ev.key === ' ') { ev.preventDefault(); setPlaying((p) => !p); }
      else if (ev.key === 'ArrowRight') { setPlaying(false); setI((x) => Math.min(steps.length - 1, x + 1)); }
      else if (ev.key === 'ArrowLeft') { setPlaying(false); setI((x) => Math.max(0, x - 1)); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [steps.length]);

  const drugs = useMemo(() => {
    const first = new Map<string, number>();
    for (const m of j.timeline.meds) first.set(m.drug, Math.min(first.get(m.drug) ?? Infinity, at(m.start)));
    return [...first.entries()].filter(([, s]) => s <= at(j.end)).sort((a, b) => a[1] - b[1]).map(([d]) => d);
  }, [j]);
  const data: TimelineData = useMemo(() => {
    const upTo = <T extends { t: string }>(xs: T[]) => xs.filter((x) => at(x.t) <= t);
    return {
      das: upTo(j.timeline.das), cdai: upTo(j.timeline.cdai), crp: upTo(j.timeline.crp), haq: upTo(j.timeline.haq),
      meds: j.timeline.meds.filter((m) => at(m.start) <= t).map((m) => (m.end && at(m.end) > t ? { ...m, end: null } : m)),
      flags: j.episodes.filter((e) => at(e.opened) <= t).map((e) => ({ id: `${e.ruleId}-${e.opened}`, ruleId: e.ruleId, severity: e.severity, title: e.title, onset: e.opened })),
      visits: upTo(j.timeline.visits), reported: [], today: steps[i]!,
    };
  }, [j, t, i, steps]);
  const replay = useMemo(() => ({ min: new Date(at(j.start) - 183 * DAY).toISOString(), max: new Date(at(j.end) + 21 * DAY).toISOString(), latent: j.latent, drugs }), [j, drugs]);

  const jump = (e: JourneyEpisode) => { setPlaying(false); setI(stepOf(e.opened)); };
  const focus = focusRule ? j.episodes.find((e) => e.ruleId === focusRule && !e.carried) : undefined;

  return (
    <div className="space-y-4">
      <div className="panel sticky top-2 z-20 flex flex-wrap items-center gap-3 p-3">
        <div className="flex items-center gap-1">
          <button type="button" className="btn btn-ghost h-9 w-9 p-0" onClick={() => { setPlaying(false); setI((x) => Math.max(0, x - 1)); }} aria-label="Previous week"><SkipBack className="h-4 w-4" /></button>
          <button type="button" className="btn btn-primary h-9 w-24" onClick={() => { if (i >= steps.length - 1) setI(0); setPlaying((p) => !p); }} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <><Pause className="h-4 w-4" />Pause</> : i >= steps.length - 1 ? <><RotateCcw className="h-4 w-4" />Replay</> : <><Play className="h-4 w-4" />Play</>}
          </button>
          <button type="button" className="btn btn-ghost h-9 w-9 p-0" onClick={() => { setPlaying(false); setI((x) => Math.min(steps.length - 1, x + 1)); }} aria-label="Next week"><SkipForward className="h-4 w-4" /></button>
        </div>
        <div className="min-w-[9rem]">
          <div className="text-base font-semibold tabular-nums">{day(steps[i]!)}</div>
          <div className="text-xs text-muted-foreground">week {i + 1} of {steps.length}{nextVisit ? ` · next visit in ${days(Math.ceil((at(nextVisit) - t) / DAY))}` : ''}</div>
        </div>
        <input type="range" min={0} max={steps.length - 1} value={i} onChange={(e) => { setPlaying(false); setI(Number(e.target.value)); }} className="min-w-[12rem] flex-1 accent-[var(--primary)]" aria-label="Replay date" />
        <div className="inline-flex rounded-lg border border-border p-0.5" role="group" aria-label="Speed">
          {SPEEDS.map((s, k) => <button key={s.label} type="button" onClick={() => setSpeed(k)} aria-pressed={speed === k} className={`rounded-md px-2 py-1 text-xs font-medium ${speed === k ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'}`}>{s.label}</button>)}
        </div>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" checked={pauseOnFlag} onChange={(e) => setPauseOnFlag(e.target.checked)} />Pause on new flags</label>
        {j.episodes.length > 0 && (
          <div className="flex w-full flex-wrap items-center gap-1.5 border-t border-border pt-2 text-xs">
            <span className="text-muted-foreground">Jump to:</span>
            {j.episodes.map((e) => (
              <button key={`${e.ruleId}-${e.opened}`} type="button" onClick={() => jump(e)} className={`rounded-md border px-2 py-0.5 font-medium ${SEV[e.severity]} ${focus === e ? 'ring-2 ring-primary/40' : ''} ${at(e.opened) <= t ? '' : 'opacity-60'}`}>
                {e.ruleId} · {e.carried ? 'open at start' : day(e.opened)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <section className="panel p-4 xl:col-span-2">
          <PatientTimeline data={data} replay={replay} />
        </section>

        <aside className="space-y-4">
          <section className="panel p-4">
            <h2 className="mb-2 flex items-center gap-2 font-semibold"><Flag className="h-4 w-4 text-primary" />Flags this week</h2>
            {!openNow.length && <p className="text-sm text-muted-foreground">Nothing for review. The rules re-run every night on what is known that day.</p>}
            <ul className="space-y-2">
              {openNow.map((e) => (
                <li key={`${e.ruleId}-${e.opened}`} className={`rounded-lg border p-3 text-sm transition-shadow ${SEV[e.severity]} ${isNew(e) ? 'shadow-md ring-2 ring-primary/50' : ''} ${resolved(e) ? 'opacity-75' : ''}`}>
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold"><span>{e.ruleId} · {e.severity === 'RED' ? 'Red' : 'Amber'}{isNew(e) ? ' · new this week' : ''}</span><span className="font-normal opacity-80">{e.carried ? 'open before this period' : `opened ${day(e.opened)}`}</span></div>
                  {resolved(e) && <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />Resolved {day(e.closed!)}: the condition no longer holds.</p>}
                  <div className="mt-1 font-medium text-foreground">{e.title}</div>
                  <p className="mt-1 line-clamp-3 text-xs text-foreground/80">{e.prompt}</p>
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-foreground/90"><CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0" />{visitLine(e, t)}</p>
                  {truthLine(e) && <p className="mt-1 text-[11px] text-fuchsia-700 dark:text-fuchsia-300">{truthLine(e)}</p>}
                  <p className="mt-1 text-[11px] text-muted-foreground">Cites {e.citation} · data: {e.triggering.length} record{e.triggering.length === 1 ? '' : 's'}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel p-4">
            <h2 className="mb-2 font-semibold">Arriving in the record</h2>
            {!recent.length && <p className="text-sm text-muted-foreground">No new data yet in this period.</p>}
            <ul className="space-y-1.5">
              {recent.map((ev) => {
                const Icon = KIND_ICON[ev.kind];
                const fresh = at(ev.t) > prev;
                return (
                  <li key={ev.id} className={`flex gap-2 rounded-md px-1.5 py-1 text-sm ${fresh ? 'bg-primary/5' : 'opacity-70'}`}>
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${ev.alert ? 'text-amber-600' : 'text-muted-foreground'}`} />
                    <span className="min-w-0">
                      <Link href={ev.href} className="font-medium hover:underline">{ev.title}</Link>
                      <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">{day(ev.t)}</span>
                      {ev.detail && <span className="block truncate text-xs text-muted-foreground" title={ev.detail}>{ev.detail}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
      </div>

      <section className="panel p-4">
        <h2 className="mb-1 font-semibold">The year in flags</h2>
        <p className="mb-3 text-sm text-muted-foreground">Each flag as the nightly run would have raised it with rule set {j.ruleVersion}. Rows appear as the replay reaches them. Lead time: days from the flag to the next rheumatologist visit. Simulated onset comes from the synthetic ground truth, which the rules never see.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-2 font-medium">Rule</th><th className="py-2 font-medium">Opened</th><th className="py-2 font-medium">Resolved</th><th className="py-2 font-medium">Next visit</th><th className="py-2 text-right font-medium">Lead time</th><th className="py-2 text-right font-medium">Simulated onset</th><th className="py-2 text-right font-medium">Flagged after onset</th></tr></thead>
            <tbody>{opened.map((e) => (
              <tr key={`${e.ruleId}-${e.opened}`} className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/40" onClick={() => jump(e)}>
                <td className="py-1.5"><span className={`mr-2 rounded border px-1.5 py-0.5 text-xs font-medium ${SEV[e.severity]}`}>{e.ruleId}</span>{e.title}</td>
                <td className="py-1.5 tabular-nums">{e.carried ? 'before the period' : day(e.opened)}</td>
                <td className="py-1.5 tabular-nums">{e.closed && at(e.closed) <= t ? day(e.closed) : <span className="text-muted-foreground">open</span>}</td>
                <td className="py-1.5 tabular-nums">{e.nextVisit ? day(e.nextVisit) : '—'}</td>
                <td className="py-1.5 text-right tabular-nums">{e.leadDays == null ? '—' : e.leadDays === 0 ? 'at the visit' : days(e.leadDays)}</td>
                <td className="py-1.5 text-right tabular-nums">{e.truthOnset ? day(e.truthOnset) : '—'}</td>
                <td className="py-1.5 text-right tabular-nums">{e.detectDays == null ? '—' : e.detectDays < 0 ? `${-e.detectDays} d before` : `${e.detectDays} d`}</td>
              </tr>
            ))}</tbody>
          </table>
          {!opened.length && <p className="py-2 text-sm text-muted-foreground">No flags yet.</p>}
        </div>
      </section>
    </div>
  );
}
