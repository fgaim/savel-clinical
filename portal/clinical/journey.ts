/**
 * Journey replay (demo mode): one patient's past year, day by day, as the system would have seen
 * it. Data arrives in date order (visits, assessments, labs, patient-reported scores, notes,
 * treatment changes); the active rule set is re-evaluated every day on what was known that day,
 * the way the nightly run does, so flags open and close on the day they would have. Each flag is
 * shown with its lead time to the next rheumatologist visit (the brief is ready before the visit)
 * and, because the cohort is synthetic, with the day the simulation says the condition began.
 *
 * Deterministic and read-only: nothing is written, no LLM is called.
 */
import { prisma } from '@/lib/prisma';
import { loadPatientSnapshot } from '@/clinical/data/snapshot';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import { activeRuleset } from '@/clinical/rules/active';
import { loadDrugMonitoring } from '@/clinical/config-loader';
import { codeLabel, eventUrl } from '@/clinical/sources';
import { safetyValue } from '@/clinical/safety';
import { ageOn, dasCategory, drugLabel, regimen, RULE_SHORT } from '@/clinical/format';
import { byRuleId } from '@/clinical/rules/backtest';
import type { PatientTimelineSnapshot, TimelineObservation } from '@/clinical/types';
import type { DrugMonitoringConfig, RulesetConfig } from '@/clinical/config-loader';
import type { TimelineData } from '@/components/clinical/patient-timeline';

const DAY = 86_400_000;

export type JourneyEventKind = 'visit' | 'assessment' | 'pro' | 'lab' | 'safety' | 'medication' | 'note';
export type JourneyEvent = { id: string; t: string; kind: JourneyEventKind; title: string; detail?: string; href: string; alert?: boolean };
export type JourneyEpisode = {
  ruleId: string;
  severity: 'RED' | 'AMBER';
  title: string;
  prompt: string;
  citation: string;
  opened: string;
  closed: string | null;
  triggering: string[];
  /** The next rheumatologist visit on or after the day it opened (past encounter or booked appointment). */
  nextVisit: string | null;
  leadDays: number | null;
  /** Already open on the first day of the period: when it really opened is outside the replay. */
  carried: boolean;
  /** Synthetic ground truth: when the simulated condition began, and days from then to the flag. */
  truthOnset: string | null;
  detectDays: number | null;
};
export type Journey = {
  patient: { id: string; syntheticId: string; name: string; age: number; sex: string; archetype: string };
  start: string;
  end: string;
  steps: string[];
  events: JourneyEvent[];
  episodes: JourneyEpisode[];
  visits: string[];
  latent: { t: string; v: number }[];
  timeline: TimelineData;
  ruleVersion: string;
};

const iso = (ms: number) => new Date(ms).toISOString();
const dayKey = (s: string) => s.slice(0, 10);
/** Whole calendar days from b to a (UTC dates), so a flag raised the evening of the onset day is 0 days late. */
const dayDiff = (a: string, b: string) => Math.round((Date.parse(dayKey(a)) - Date.parse(dayKey(b))) / DAY);
const fmt = (v: number | null) => (v == null ? '—' : Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const VISIT: Record<string, string> = { outpatient_rheumatology: 'Rheumatology visit', nurse_followup: 'Nurse follow-up', telephone: 'Telephone follow-up' };
const SAFETY_CATS = new Set(['screening', 'immunization', 'reproductive', 'drug_level']);

/** Observations grouped per day and category into one readable event. */
function observationEvents(p: PatientTimelineSnapshot, from: number): JourneyEvent[] {
  const groups = new Map<string, TimelineObservation[]>();
  for (const o of p.observations) {
    if (new Date(o.observedAt).getTime() < from) continue;
    const cat = SAFETY_CATS.has(o.category) ? 'safety' : o.category;
    const k = `${dayKey(o.observedAt)}|${cat}`;
    groups.set(k, [...(groups.get(k) ?? []), o]);
  }
  const out: JourneyEvent[] = [];
  for (const [k, obs] of groups) {
    const cat = k.split('|')[1]!;
    const first = obs[0]!;
    const parts = obs.map((o) => `${codeLabel(o.code)} ${o.valueNum != null ? fmt(o.valueNum) : safetyValue(o.code, o.valueText, o.valueNum)}${o.unit && o.valueNum != null && !['score', 'joints'].includes(o.unit) ? ` ${o.unit}` : ''}`);
    const abnormal = obs.some((o) => o.valueNum != null && ((o.refHigh != null && o.valueNum > o.refHigh) || (o.refLow != null && o.valueNum < o.refLow)));
    if (cat === 'disease_activity') {
      const das = obs.find((o) => o.code === 'DAS28-CRP');
      const c = das ? dasCategory(das.valueNum) : null;
      out.push({ id: (das ?? first).id, t: first.observedAt, kind: 'assessment', title: das ? `DAS28-CRP ${fmt(das.valueNum)}${c ? ` (${c})` : ''}` : 'Disease activity assessment', detail: parts.filter((x) => !x.startsWith('DAS28-CRP')).join(' · '), href: eventUrl(p.id, (das ?? first).id), alert: c === 'high' || c === 'moderate' });
    } else if (cat === 'pro') {
      out.push({ id: first.id, t: first.observedAt, kind: 'pro', title: 'Patient-reported scores', detail: parts.join(' · '), href: eventUrl(p.id, first.id) });
    } else if (cat === 'safety_lab') {
      out.push({ id: first.id, t: first.observedAt, kind: 'lab', title: abnormal ? 'Safety labs (outside reference)' : 'Safety labs', detail: parts.join(' · '), href: eventUrl(p.id, first.id), alert: abnormal });
    } else {
      out.push({ id: first.id, t: first.observedAt, kind: 'safety', title: 'Screening and prevention', detail: parts.join(' · '), href: eventUrl(p.id, first.id), alert: obs.some((o) => o.valueText === 'positive' || o.valueText === 'planning_pregnancy' || o.valueText === 'pregnant') });
    }
  }
  return out;
}

function medicationEvents(p: PatientTimelineSnapshot, from: number): JourneyEvent[] {
  const out: JourneyEvent[] = [];
  const meds = [...p.medications].sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (const [i, m] of meds.entries()) {
    const prev = meds.slice(0, i).reverse().find((x) => x.drugName === m.drugName);
    const continues = prev && prev.endDate && Math.abs(new Date(prev.endDate).getTime() - new Date(m.startDate).getTime()) <= 2 * DAY;
    if (new Date(m.startDate).getTime() >= from) {
      const title = continues ? `${m.isFullDose ? 'Dose changed' : 'Dose reduced'}: ${regimen(m)}` : `Started ${regimen(m)}`;
      out.push({ id: m.id, t: m.startDate, kind: 'medication', title, detail: m.changeReason ?? undefined, href: eventUrl(p.id, m.id) });
    }
    const next = meds.slice(i + 1).find((x) => x.drugName === m.drugName);
    const stopped = m.endDate && (!next || new Date(next.startDate).getTime() - new Date(m.endDate).getTime() > 2 * DAY);
    if (stopped && new Date(m.endDate!).getTime() >= from) out.push({ id: `${m.id}-stop`, t: m.endDate!, kind: 'medication', title: `Stopped ${drugLabel(m.drugName)}`, detail: m.changeReason ?? undefined, href: eventUrl(p.id, m.id) });
  }
  return out;
}

/**
 * Re-runs the rules at the end of every day from `start` to `end` on what was known by then (the
 * nightly run), and returns each flag episode: the day it opened and the day it stopped holding.
 */
export function flagEpisodes(snap: PatientTimelineSnapshot, start: number, end: number, config: RulesetConfig, dm: DrugMonitoringConfig): JourneyEpisode[] {
  const episodes: JourneyEpisode[] = [];
  const open = new Map<string, JourneyEpisode>();
  for (let t = start; t <= end; t += DAY) {
    const flags = evaluatePatientRules(snap, new Date(t), config, dm).filter((f) => f.severity !== 'INFO');
    const seen = new Set<string>();
    for (const f of flags) {
      seen.add(f.ruleId);
      if (open.has(f.ruleId)) continue;
      const e: JourneyEpisode = { ruleId: f.ruleId, severity: f.severity as 'RED' | 'AMBER', title: f.title, prompt: f.promptForReview, citation: f.citationKey, opened: iso(t), closed: null, carried: t === start, triggering: f.triggeringEventIds, nextVisit: null, leadDays: null, truthOnset: null, detectDays: null };
      open.set(f.ruleId, e);
      episodes.push(e);
    }
    for (const [id, e] of open) if (!seen.has(id)) { e.closed = iso(t); open.delete(id); }
  }
  return episodes;
}

export async function buildJourney(patientId: string, opts: { months?: number; now?: Date } = {}): Promise<Journey | null> {
  const p = await loadPatientSnapshot(patientId, { groundTruth: true });
  if (!p) return null;
  const now = opts.now ?? new Date();
  const end = new Date(now.toISOString().slice(0, 10) + 'T23:59:59Z').getTime();
  const start = end - (opts.months ?? 12) * 30.44 * DAY;
  const gt = p.groundTruth;
  const snap: PatientTimelineSnapshot = { ...p, groundTruth: undefined }; // the engine never sees the ground truth
  const [active, appts] = await Promise.all([
    activeRuleset(),
    prisma.appointment.findMany({ where: { patientId: p.id, kind: 'rheumatologist', status: { not: 'cancelled' }, startsAt: { gte: new Date(start) } }, select: { startsAt: true } }),
  ]);
  const dm = loadDrugMonitoring();

  const episodes = flagEpisodes(snap, start, end, active.config, dm);
  // A flag that was already open on day one opened before the window: keep it, marked as such by its date.

  const visitTimes = [
    ...p.encounters.filter((e) => e.encounterType === 'outpatient_rheumatology').map((e) => new Date(e.occurredAt).getTime()),
    ...appts.map((a) => a.startsAt.getTime()),
  ].sort((a, b) => a - b);
  for (const e of episodes) {
    if (e.carried) continue;
    const o = new Date(e.opened).getTime();
    const v = visitTimes.find((x) => x >= o - DAY / 2);
    if (v != null) { e.nextVisit = iso(v); e.leadDays = Math.max(0, dayDiff(iso(v), e.opened)); }
    const labels = (gt?.labels ?? []).filter((l) => l.ruleId === e.ruleId);
    const label = labels.find((l) => new Date(l.onsetDate).getTime() <= o && (!l.endDate || new Date(l.endDate).getTime() >= o))
      ?? labels.find((l) => Math.abs(new Date(l.onsetDate).getTime() - o) <= 30 * DAY);
    if (label) { e.truthOnset = label.onsetDate; e.detectDays = dayDiff(e.opened, label.onsetDate); }
  }

  const events: JourneyEvent[] = [
    ...p.encounters.filter((e) => new Date(e.occurredAt).getTime() >= start).map((e) => ({ id: e.id, t: e.occurredAt, kind: 'visit' as const, title: VISIT[e.encounterType] ?? e.encounterType, detail: e.clinicianName, href: eventUrl(p.id, e.id) })),
    ...observationEvents(p, start),
    ...medicationEvents(p, start),
    ...p.notes.filter((n) => new Date(n.authoredAt).getTime() >= start).map((n) => ({ id: n.id, t: n.authoredAt, kind: 'note' as const, title: `Clinic note${n.authorName ? ` · ${n.authorName}` : ''}`, detail: n.rawText.replace(/\s+/g, ' ').slice(0, 220), href: eventUrl(p.id, n.id) })),
  ].filter((e) => new Date(e.t).getTime() <= end).sort((a, b) => a.t.localeCompare(b.t));

  const steps: string[] = [];
  for (let t = start; t <= end; t += 7 * DAY) steps.push(iso(t));
  if (steps.at(-1)! < iso(end)) steps.push(iso(end));

  const obs = (code: string) => p.observations.filter((o) => o.code === code && o.valueNum != null).map((o) => ({ t: o.observedAt, v: o.valueNum!, id: o.id }));
  const timeline: TimelineData = {
    das: obs('DAS28-CRP'), cdai: obs('CDAI'), crp: obs('CRP'), haq: obs('HAQ-DI'),
    meds: p.medications.map((m) => ({ id: m.id, drug: drugLabel(m.drugName), cls: m.drugClass, label: regimen(m), start: m.startDate, end: m.endDate ?? null, reduced: !m.isFullDose })),
    flags: [],
    visits: p.encounters.map((e) => ({ id: e.id, t: e.occurredAt, kind: e.encounterType })),
    reported: [],
    today: iso(end),
  };

  return {
    patient: { id: p.id, syntheticId: p.syntheticId, name: `${p.givenName} ${p.familyName}`, age: ageOn(p.birthDate), sex: p.sex, archetype: gt?.archetype ?? 'typical' },
    start: iso(start), end: iso(end), steps, events,
    episodes: episodes.sort((a, b) => a.opened.localeCompare(b.opened) || byRuleId(a.ruleId, b.ruleId)),
    visits: visitTimes.filter((v) => v >= start).map(iso),
    latent: (gt?.latent ?? []).filter((l) => new Date(l.date).getTime() >= start - 400 * DAY).map((l) => ({ t: l.date, v: l.das28 })),
    timeline,
    ruleVersion: active.version,
  };
}

// ------------------------------------------------------------------ curated stories

/** One story per rule: what the replay shows, in a line. */
export const STORIES: Record<string, { title: string; text: string }> = {
  R7: { title: 'Flare after tapering', text: 'A dose is reduced in remission; activity climbs back, and the flag opens the day the rising score is recorded, pointing at the taper.' },
  R4: { title: 'Ready for a tapering review', text: 'Sustained remission on advanced therapy: the flag suggests a review, not a change.' },
  R3: { title: 'Not at target', text: 'Six months on therapy without reaching the treat-to-target goal.' },
  R2: { title: 'No improvement at 3 months', text: 'Too little change three months after a treatment change.' },
  R6: { title: 'Safety labs slipping', text: 'Monitoring bloods fall overdue for the current DMARD.' },
  R5: { title: 'Glucocorticoids not coming down', text: 'Prednisolone continues beyond the window the guideline allows.' },
  R8: { title: 'Lost to follow-up', text: 'No visit within the expected interval for the current disease activity.' },
  R9: { title: 'Biologic started without screening on record', text: 'TB and hepatitis screening not documented around the start.' },
  R10: { title: 'Pregnancy plans on a teratogenic drug', text: 'Pregnancy plans are recorded while a contraindicated drug or its washout is current.' },
  R11: { title: 'Vaccinations not documented', text: 'Advanced therapy without a documented pneumococcal or zoster vaccination.' },
  R12: { title: 'JAK inhibitor with a risk factor', text: 'Age, smoking or cardiovascular history alongside a JAK inhibitor (EMA 2023).' },
};

export type Story = { ruleId: string; title: string; text: string; patientId: string; syntheticId: string; name: string; onset: string };
let storyCache: { at: number; key: string; stories: Story[] } | null = null;

/**
 * Picks one patient per rule from the synthetic ground truth: a condition that began two to ten
 * months ago (room to see before and after), closest to six months ago, among active records.
 */
export async function journeyStories(now = new Date()): Promise<Story[]> {
  const key = `${await prisma.patient.count()}|${(await prisma.ruleSet.findFirst({ where: { status: 'ACTIVE' }, select: { id: true } }))?.id}`;
  if (storyCache && storyCache.key === key && Date.now() - storyCache.at < 3_600_000) return storyCache.stories;
  const rows = await prisma.$queryRaw<{ id: string; syntheticId: string; givenName: string; familyName: string; ruleId: string; onset: string }[]>`
    SELECT p.id, p."syntheticId", p."givenName", p."familyName", l->>'ruleId' AS "ruleId", l->>'onsetDate' AS onset
    FROM "Patient" p, jsonb_array_elements(p."groundTruth"->'labels') l
    WHERE p.status = 'ACTIVE'
      AND (l->>'onsetDate')::timestamptz BETWEEN ${new Date(now.getTime() - 300 * DAY)} AND ${new Date(now.getTime() - 60 * DAY)}`;
  const target = now.getTime() - 182 * DAY;
  const best = new Map<string, (typeof rows)[number][]>();
  for (const r of rows) best.set(r.ruleId, [...(best.get(r.ruleId) ?? []), r]);
  const stories: Story[] = [];
  for (const [ruleId, list] of [...best.entries()].sort(([a], [b]) => byRuleId(a, b))) {
    if (!STORIES[ruleId]) continue;
    list.sort((a, b) => Math.abs(new Date(a.onset).getTime() - target) - Math.abs(new Date(b.onset).getTime() - target) || a.id.localeCompare(b.id));
    // The rules must actually catch it in the replay (they miss some cases; those are not the story),
    // and the best story is a flag that opens before a visit (1–60 days), as in the nightly run.
    let pick: { c: (typeof list)[number]; score: number } | null = null;
    for (const c of list.slice(0, 6)) {
      const j = await buildJourney(c.id, { now });
      const e = j?.episodes.find((x) => x.ruleId === ruleId && !x.carried);
      if (!e) continue;
      const score = e.leadDays != null && e.leadDays >= 1 && e.leadDays <= 60 ? 2 : e.leadDays === 0 ? 1 : 0;
      if (!pick || score > pick.score) pick = { c, score };
      if (score === 2) break;
    }
    if (pick) stories.push({ ruleId, ...STORIES[ruleId], patientId: pick.c.id, syntheticId: pick.c.syntheticId, name: `${pick.c.givenName} ${pick.c.familyName}`, onset: pick.c.onset });
  }
  storyCache = { at: Date.now(), key, stories };
  return stories;
}

export const ruleShort = (id: string) => RULE_SHORT[id] ?? id;
