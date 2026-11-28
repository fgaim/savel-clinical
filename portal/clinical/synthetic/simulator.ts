/**
 * Synthetic RA cohort simulator, v2 (spec §4.1). Synthetic data only.
 *
 * Each patient is simulated week by week from diagnosis to the reference date:
 *   1. a latent disease-activity process (DAS28-CRP scale) pulled toward a treated set-point, with
 *      noise and Poisson flares whose hazard rises after a dose reduction;
 *   2. drugs with patient-specific response (responder or not), a ramp-in, and diminishing returns;
 *   3. a clinic process: visits every 3 months when active, 6 when stable, with missed visits and
 *      lost-to-follow-up spells; safety labs per drug interval with patient adherence;
 *   4. a clinician-behaviour model: treat-to-target escalation along a csDMARD → TNFi → other
 *      mechanism ladder with configurable therapeutic inertia, glucocorticoid bridging (and
 *      persistence), tapering in sustained remission, re-escalation after flares, adverse events,
 *      and EMA 2023 JAK-inhibitor caution for at-risk patients;
 *   5. measurements observed from the latent state with noise, and notes written from them.
 *
 * Ground-truth labels are computed from the latent state and the true process, never from the
 * rules engine, so evaluation measures the rules instead of restating them. Archetypes change
 * behaviour (inertia, adherence, taper propensity), not labels. Deterministic per (seed, index,
 * reference date): a 200-patient cohort is the first 200 of the 1,000-patient one.
 */
import { loadSyntheticConfig, loadDrugMonitoring, type SyntheticCohortConfig, type DrugMonitoringConfig } from '@/clinical/config-loader';
import { writeNote, type NoteVisit } from '@/clinical/synthetic/notes';
import { CARE_TEAM, type Archetype, type DrugClass, type GroundTruthLabel, type GroundTruthNoteFact, type PatientTimelineSnapshot, type TimelineAppointment, type TimelineEncounter, type TimelineMedication, type TimelineNote, type TimelineObservation } from '@/clinical/types';

const DAY = 86_400_000;
const WEEK = 7 * DAY;

// ------------------------------------------------------------------ names (synthetic)
const FEMALE = ['Astrid', 'Karin', 'Linnea', 'Ingrid', 'Sofia', 'Eva', 'Hanna', 'Maja', 'Birgitta', 'Helena', 'Sara', 'Anna', 'Kerstin', 'Maria', 'Ebba', 'Klara', 'Elin', 'Ida', 'Johanna', 'Malin', 'Ulla', 'Gunilla', 'Agneta', 'Lena', 'Monica', 'Annika', 'Frida', 'Alva', 'Nora', 'Amira', 'Leila', 'Fatima', 'Elsa', 'Wilma', 'Sigrid', 'Margareta', 'Inger', 'Britt', 'Camilla', 'Therese'];
const MALE = ['Erik', 'Lars', 'Anders', 'Johan', 'Per', 'Mikael', 'Henrik', 'Fredrik', 'Oskar', 'Nils', 'Sven', 'Magnus', 'Gustav', 'Viktor', 'Karl', 'Jan', 'Bengt', 'Stefan', 'Mats', 'Ali', 'Omar', 'Daniel', 'Jonas', 'Olof', 'Håkan', 'Göran', 'Leif', 'Emil', 'Axel', 'Hugo'];
const FAMILY = ['Andersson', 'Johansson', 'Karlsson', 'Nilsson', 'Eriksson', 'Larsson', 'Olsson', 'Persson', 'Svensson', 'Gustafsson', 'Pettersson', 'Jonsson', 'Jansson', 'Hansson', 'Bengtsson', 'Jönsson', 'Lindberg', 'Jakobsson', 'Magnusson', 'Lindström', 'Lindqvist', 'Lindgren', 'Berg', 'Axelsson', 'Bergström', 'Lundberg', 'Lind', 'Lundgren', 'Lundqvist', 'Mattsson', 'Berglund', 'Fredriksson', 'Sandberg', 'Henriksson', 'Forsberg', 'Sjöberg', 'Wallin', 'Engström', 'Eklund', 'Danielsson', 'Lundin', 'Håkansson', 'Björk', 'Bergman', 'Gunnarsson', 'Holm', 'Wikström', 'Samuelsson', 'Isaksson', 'Fransson', 'Bergqvist', 'Nyström', 'Holmberg', 'Arvidsson', 'Löfgren', 'Söderberg', 'Nyberg', 'Blomqvist', 'Claesson', 'Nordström', 'Hassan', 'Ahmed', 'Yilmaz', 'Kovač', 'Novak'];

// ------------------------------------------------------------------ regimens
type Regimen = { dose: number; unit: string; freq: string; route: string };
type DrugDef = { cls: DrugClass; full: Regimen[]; taper?: Regimen; label: string };

const DRUGS: Record<string, DrugDef> = {
  methotrexate: { cls: 'csDMARD', label: 'Methotrexate', full: [{ dose: 15, unit: 'mg', freq: 'weekly', route: 'oral' }, { dose: 20, unit: 'mg', freq: 'weekly', route: 'oral' }, { dose: 25, unit: 'mg', freq: 'weekly', route: 'sc' }], taper: { dose: 10, unit: 'mg', freq: 'weekly', route: 'oral' } },
  leflunomide: { cls: 'csDMARD', label: 'Leflunomide', full: [{ dose: 20, unit: 'mg', freq: 'daily', route: 'oral' }], taper: { dose: 10, unit: 'mg', freq: 'daily', route: 'oral' } },
  sulfasalazine: { cls: 'csDMARD', label: 'Sulfasalazine', full: [{ dose: 2000, unit: 'mg', freq: 'daily', route: 'oral' }] },
  hydroxychloroquine: { cls: 'csDMARD', label: 'Hydroxychloroquine', full: [{ dose: 200, unit: 'mg', freq: 'daily', route: 'oral' }] },
  adalimumab: { cls: 'bDMARD', label: 'Adalimumab', full: [{ dose: 40, unit: 'mg', freq: 'every 2 weeks', route: 'sc' }], taper: { dose: 40, unit: 'mg', freq: 'every 3 weeks', route: 'sc' } },
  etanercept: { cls: 'bDMARD', label: 'Etanercept', full: [{ dose: 50, unit: 'mg', freq: 'weekly', route: 'sc' }], taper: { dose: 25, unit: 'mg', freq: 'weekly', route: 'sc' } },
  certolizumab: { cls: 'bDMARD', label: 'Certolizumab pegol', full: [{ dose: 200, unit: 'mg', freq: 'every 2 weeks', route: 'sc' }], taper: { dose: 200, unit: 'mg', freq: 'every 4 weeks', route: 'sc' } },
  tocilizumab: { cls: 'bDMARD', label: 'Tocilizumab', full: [{ dose: 162, unit: 'mg', freq: 'weekly', route: 'sc' }], taper: { dose: 162, unit: 'mg', freq: 'every 2 weeks', route: 'sc' } },
  abatacept: { cls: 'bDMARD', label: 'Abatacept', full: [{ dose: 125, unit: 'mg', freq: 'weekly', route: 'sc' }], taper: { dose: 125, unit: 'mg', freq: 'every 2 weeks', route: 'sc' } },
  rituximab: { cls: 'bDMARD', label: 'Rituximab', full: [{ dose: 1000, unit: 'mg', freq: 'every 6 months', route: 'iv' }], taper: { dose: 500, unit: 'mg', freq: 'every 6 months', route: 'iv' } },
  tofacitinib: { cls: 'tsDMARD', label: 'Tofacitinib', full: [{ dose: 5, unit: 'mg', freq: 'twice daily', route: 'oral' }], taper: { dose: 5, unit: 'mg', freq: 'daily', route: 'oral' } },
  baricitinib: { cls: 'tsDMARD', label: 'Baricitinib', full: [{ dose: 4, unit: 'mg', freq: 'daily', route: 'oral' }], taper: { dose: 2, unit: 'mg', freq: 'daily', route: 'oral' } },
  upadacitinib: { cls: 'tsDMARD', label: 'Upadacitinib', full: [{ dose: 15, unit: 'mg', freq: 'daily', route: 'oral' }] },
  prednisolone: { cls: 'glucocorticoid', label: 'Prednisolone', full: [{ dose: 10, unit: 'mg', freq: 'daily', route: 'oral' }] },
};

const TNFI = ['adalimumab', 'etanercept', 'certolizumab'];
const OTHER_BIO = ['tocilizumab', 'abatacept', 'rituximab'];
const JAKI = ['tofacitinib', 'baricitinib', 'upadacitinib'];

// ------------------------------------------------------------------ helpers
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const pick = <T,>(rng: Rng, a: readonly T[]): T => a[Math.floor(rng() * a.length)]!;
const normal = (rng: Rng, mean = 0, sd = 1) => mean + sd * Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) * Math.cos(2 * Math.PI * rng());
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const between = (rng: Rng, [lo, hi]: readonly [number, number]) => lo + Math.round(rng() * (hi - lo));
const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const days = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
function weighted<K extends string>(rng: Rng, w: Record<K, number>): K {
  const entries = Object.entries(w) as [K, number][];
  let r = rng() * entries.reduce((s, [, x]) => s + x, 0);
  for (const [k, x] of entries) if ((r -= x) <= 0) return k;
  return entries[0]![0];
}
/** Snap a date to a weekday clinic slot (08:00–15:30 local ≈ 07:00–14:30 UTC). */
function clinicSlot(rng: Rng, d: Date): Date {
  const x = new Date(d);
  while (x.getUTCDay() === 0 || x.getUTCDay() === 6) x.setTime(x.getTime() + DAY);
  x.setUTCHours(7 + Math.floor(rng() * 8), rng() < 0.5 ? 0 : 30, 0, 0);
  return x;
}

/** DAS28-CRP from its components (CRP in mg/L, patient global 0–100 mm). */
export function computeDas28Crp(tjc28: number, sjc28: number, crpMgL: number, pgaMm: number): number {
  return round(0.56 * Math.sqrt(Math.max(0, tjc28)) + 0.28 * Math.sqrt(Math.max(0, sjc28)) + 0.36 * Math.log(Math.max(0, crpMgL) + 1) + 0.014 * clamp(pgaMm, 0, 100) + 0.96, 2);
}

/** CDAI from its components (patient and evaluator globals in mm, converted to 0–10). */
export function computeCdai(tjc28: number, sjc28: number, pgaMm: number, egaMm: number): number {
  return round(tjc28 + sjc28 + pgaMm / 10 + egaMm / 10, 1);
}

/** Expected components at activity fraction a (0–1), without noise. */
const expected = (a: number) => ({ tjc: Math.pow(a, 1.3) * 20, sjc: Math.pow(a, 1.45) * 14, crp: Math.exp(0.9 + a * 3.3), pga: a * 88 + 6 });
/**
 * The activity fraction whose expected components give a DAS28-CRP of `d` (bisection), so the
 * measured score is an unbiased, noisy observation of the latent value.
 */
function fractionFor(d: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    const e = expected(mid);
    if (computeDas28Crp(e.tjc, e.sjc, e.crp, e.pga) < d) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ------------------------------------------------------------------ simulation
type Active = { drug: string; stmt: TimelineMedication; level: number; tapered: boolean; started: Date; response: number };

export type SimulateOptions = { size?: number; seed?: number; referenceDate?: Date; cfg?: SyntheticCohortConfig; monitoring?: DrugMonitoringConfig };

export function simulateCohort(opts: SimulateOptions = {}): PatientTimelineSnapshot[] {
  const cfg = opts.cfg ?? loadSyntheticConfig();
  const mon = opts.monitoring ?? loadDrugMonitoring();
  const size = opts.size ?? cfg.default_cohort_size;
  const seed = opts.seed ?? cfg.default_seed;
  const ref = opts.referenceDate ?? new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const out: PatientTimelineSnapshot[] = [];
  for (let i = 1; i <= size; i++) out.push(simulatePatient(i, mulberry32(seed * 31 + i * 7919), cfg, mon, ref));
  return out;
}

function simulatePatient(index: number, rng: Rng, cfg: SyntheticCohortConfig, mon: DrugMonitoringConfig, ref: Date): PatientTimelineSnapshot {
  const sid = `SYN-RA-${String(index).padStart(4, '0')}`;
  const D = cfg.disease;
  const C = cfg.clinic;
  const archetype = weighted(rng, Object.fromEntries(Object.entries(cfg.archetypes).map(([k, v]) => [k, v.weight]))) as Archetype;
  const A = cfg.archetypes[archetype]!;
  const sex: 'female' | 'male' = rng() < cfg.demographics.female_share ? 'female' : 'male';
  const givenName = pick(rng, sex === 'female' ? FEMALE : MALE);
  const familyName = pick(rng, FAMILY);
  const region = weighted(rng, cfg.regions);
  const followYears = cfg.followup_years_min + rng() * (cfg.followup_years_max - cfg.followup_years_min);
  const diagnosis = addDays(ref, -Math.round(followYears * 365));
  diagnosis.setUTCHours(0, 0, 0, 0);
  const ageAtDx = clamp(Math.round(normal(rng, cfg.demographics.age_at_diagnosis_mean, cfg.demographics.age_at_diagnosis_sd)), 19, 85);
  const birth = addDays(diagnosis, -Math.round(ageAtDx * 365.25 + rng() * 300));
  const comorbidities = Object.entries(cfg.demographics.comorbidity_prevalence).filter(([, p]) => rng() < p * (ageAtDx > 60 ? 1.4 : 0.8)).map(([k]) => k);
  const smoker = rng() < cfg.demographics.smoker_share;
  const rf = rng() < cfg.demographics.rf_positive_share;
  const acpa = rng() < cfg.demographics.acpa_positive_share + (rf ? 0.15 : -0.2);
  const ageAt = (d: Date) => (d.getTime() - birth.getTime()) / (365.25 * DAY);
  const jakRisk = () => ageAt(cursor) >= 65 || smoker || comorbidities.includes('cardiovascular_disease') || comorbidities.includes('prior_malignancy');

  // Care team: a primary rheumatologist; nurses share follow-ups.
  const doctors = CARE_TEAM.filter((m) => m.role === 'CLINICIAN' || m.role === 'CLINICAL_LEAD');
  const nurses = CARE_TEAM.filter((m) => m.role === 'NURSE');
  const primary = weighted(rng, Object.fromEntries(doctors.map((d) => [d.key, d.share]))) as string;
  const doctorFor = () => (rng() < 0.8 ? doctors.find((d) => d.key === primary)! : pick(rng, doctors));
  const location = `Rheumatology clinic, Region ${region}`;

  const encounters: TimelineEncounter[] = [];
  const observations: TimelineObservation[] = [];
  const medications: TimelineMedication[] = [];
  const notes: TimelineNote[] = [];
  const appointments: TimelineAppointment[] = [];
  const facts: GroundTruthNoteFact[] = [];
  const latentSeries: { date: string; das28: number }[] = [];
  let encN = 0, obsN = 0, medN = 0, noteN = 0;

  // Disease state
  const severity = clamp(normal(rng, D.baseline_das28_mean, D.baseline_das28_sd) + (acpa ? 0.2 : 0) + (smoker ? 0.15 : 0), 3.4, 7.6);
  let base = severity;
  let z = severity;
  let F = 0; // flare component
  const refractoryFactor = archetype === 'refractory' ? 0.45 : 1;

  // Treatment state
  const active = new Map<string, Active>();
  let gc = null as { stmt: TimelineMedication; started: Date; persistent: boolean } | null;
  const tried = new Set<string>();
  let lastChange: Date | null = null;
  let latentAtChange = severity;
  let lastTaper = null as { date: Date; drug: string; preLatent: number; flareAt: Date | null; flare12: boolean; risk: number } | null;
  const tapers: { date: string; drug: string; flareWithin12m: 0 | 1 | null }[] = [];
  const taperReview = new Map<string, Date>();
  let measuredRemSince: Date | null = null;
  /** Weekly latent activity, most recent last (26 weeks): R3/R4 truth is about sustained state, not one week. */
  const recentLatent: number[] = [];
  let lastDraw: Date | null = null;
  let lastActivityVisit: Date | null = null;
  let lostSpellDone = false;

  const effect = (drug: string) => {
    const e = cfg.drug_effects[drug];
    return typeof e === 'object' ? e : { class: DRUGS[drug]!.cls, effect: 1, response_rate: 0.5 };
  };
  const taperShare = typeof cfg.drug_effects.taper_effect_share === 'number' ? cfg.drug_effects.taper_effect_share : 0.75;

  const newStmt = (drug: string, r: Regimen, start: Date, opts: { status?: TimelineMedication['status']; full?: boolean; reason: string }): TimelineMedication => {
    const s: TimelineMedication = {
      id: `${sid}-MED-${++medN}`, drugName: drug, drugClass: DRUGS[drug]!.cls, dose: r.dose, doseUnit: r.unit, frequency: r.freq, route: r.route,
      startDate: start.toISOString(), endDate: null, status: opts.status ?? 'active', isFullDose: opts.full ?? true, taperingReviewAt: null, changeReason: opts.reason, source: 'synthetic_ehr',
    };
    medications.push(s);
    return s;
  };
  const end = (s: TimelineMedication, at: Date, stopped = false) => {
    s.endDate = at.toISOString();
    if (stopped) s.status = 'stopped';
  };
  const start = (drug: string, at: Date, reason: string) => {
    const resp = rng() < effect(drug).response_rate * (archetype === 'refractory' ? 0.6 : 1) ? 0.8 + rng() * 0.4 : 0.1 + rng() * 0.25;
    const stmt = newStmt(drug, DRUGS[drug]!.full[0]!, at, { reason });
    active.set(drug, { drug, stmt, level: 0, tapered: false, started: at, response: resp });
    tried.add(drug);
    if (DRUGS[drug]!.cls !== 'glucocorticoid') { lastChange = at; latentAtChange = z + F; }
  };
  const stop = (drug: string, at: Date, reason: string) => {
    const a = active.get(drug);
    if (!a) return;
    end(a.stmt, at, true);
    a.stmt.changeReason = `${a.stmt.changeReason ?? ''}${a.stmt.changeReason ? '; ' : ''}stopped: ${reason}`;
    active.delete(drug);
    if (DRUGS[drug]!.cls !== 'glucocorticoid') { lastChange = at; latentAtChange = z + F; }
  };
  const setRegimen = (drug: string, at: Date, r: Regimen, tapered: boolean, reason: string, level?: number) => {
    const a = active.get(drug)!;
    end(a.stmt, at);
    a.stmt = newStmt(drug, r, at, { status: tapered ? 'tapered' : 'active', full: !tapered, reason });
    a.tapered = tapered;
    if (level !== undefined) a.level = level;
    lastChange = at;
    latentAtChange = z + F;
  };
  const advanced = () => [...active.values()].find((a) => DRUGS[a.drug]!.cls === 'bDMARD' || DRUGS[a.drug]!.cls === 'tsDMARD') ?? null;
  const dmardsOn = () => [...active.values()].filter((a) => DRUGS[a.drug]!.cls !== 'glucocorticoid');

  /**
   * Treated set-point. Each drug removes a fraction of the activity above the remission floor
   * (fraction = configured effect / 3.4, scaled by the patient's response, ramp-in, dose level and
   * tapering); fractions combine multiplicatively, so a second drug helps less than the first.
   */
  const FLOOR = 1.8;
  const setPoint = (t: Date) => {
    let remaining = 1;
    for (const a of active.values()) {
      const ramp = Math.min(1, days(a.started, t) / 56);
      const lvl = 1 + a.level * 0.12;
      const share = a.tapered ? taperShare : 1;
      const gcScale = a.drug === 'prednisolone' ? clamp(a.stmt.dose / 10, 0.3, 1.2) : 1;
      const f = clamp((effect(a.drug).effect / 3.4) * a.response * refractoryFactor * ramp * lvl * share * gcScale, 0, 0.9);
      remaining *= 1 - f;
    }
    return FLOOR + rng() * 0.1 + Math.max(0, base - FLOOR) * remaining;
  };

  // Ground-truth label episodes
  const labels: GroundTruthLabel[] = [];
  const open = new Map<string, GroundTruthLabel>();
  const track = (ruleId: GroundTruthLabel['ruleId'], key: string, cond: boolean, at: Date, reason: string) => {
    const k = `${ruleId}:${key}`;
    const cur = open.get(k);
    if (cond && !cur) {
      const l: GroundTruthLabel = { ruleId, key, onsetDate: at.toISOString(), endDate: null, reason };
      open.set(k, l);
      labels.push(l);
    } else if (!cond && cur) {
      cur.endDate = at.toISOString();
      open.delete(k);
    }
  };

  // Observation helpers
  const obs = (at: Date, category: TimelineObservation['category'], code: string, value: number, unit: string, encounterId: string | null, refRange?: [number, number], source = 'synthetic_ehr') => {
    observations.push({ id: `${sid}-OBS-${++obsN}`, encounterId, observedAt: at.toISOString(), category, code, valueNum: value, unit, refLow: refRange?.[0] ?? null, refHigh: refRange?.[1] ?? null, source, provenance: 'structured_record' });
  };
  const RR = cfg.labs.reference_ranges;
  const drawLabs = (at: Date, activity: number, encounterId: string | null, aeAlt = false) => {
    const female = sex === 'female';
    const on = (d: string) => active.has(d);
    const hb = round(normal(rng, female ? 133 : 146, 7) - activity * 14, 0);
    const wbc = round(clamp(normal(rng, 6.4, 1.2) + (gc ? 1.6 : 0) - (on('tocilizumab') ? 1.4 : 0) - (on('methotrexate') ? 0.3 : 0), 1.8, 16), 1);
    const plt = round(clamp(normal(rng, 255, 45) + activity * 90, 90, 650), 0);
    const altBase = 0.33 + (on('methotrexate') ? 0.1 : 0) + (on('leflunomide') ? 0.1 : 0) + (on('tocilizumab') ? 0.12 : 0);
    const alt = round(aeAlt ? 1.6 + rng() * 0.9 : clamp(normal(rng, altBase, 0.11), 0.1, 1.4), 2);
    const crea = round(normal(rng, female ? 66 : 82, 9) + Math.max(0, ageAt(at) - 60) * 0.5, 0);
    const lab = 'synthetic_lab_export';
    obs(at, 'safety_lab', 'HB', hb, 'g/L', encounterId, [RR.HB![0], RR.HB![1]], lab);
    obs(at, 'safety_lab', 'CBC', wbc, '10^9/L', encounterId, [RR.WBC![0], RR.WBC![1]], lab);
    obs(at, 'safety_lab', 'PLT', plt, '10^9/L', encounterId, [RR.PLT![0], RR.PLT![1]], lab);
    obs(at, 'safety_lab', 'ALT', alt, 'µkat/L', encounterId, [RR.ALT![0], RR.ALT![1]], lab);
    obs(at, 'safety_lab', 'CREATININE', crea, 'µmol/L', encounterId, [RR.CREATININE![0], RR.CREATININE![1]], lab);
    lastDraw = at;
    return { alt };
  };
  /** Monitoring interval that applies now: the strictest of the current drugs (null when none needs labs). */
  const interval = () => {
    const ivs = dmardsOn().map((a) => mon.drugs[a.drug]?.interval_days).filter((x): x is number => typeof x === 'number');
    return ivs.length ? Math.min(...ivs) : null;
  };

  // Visits
  let cursor = new Date(diagnosis);
  let nextVisit = new Date(diagnosis);
  let lastMeasured: number | null = null;
  let aboveTargetVisits = 0; // consecutive doctor visits above target: escalation waits for persistence
  let dasAtChange: number | null = null; // measured activity when treatment last changed (EULAR 3-month improvement check)

  const visit = (t: Date) => {
    const latent = z + F;
    const isFirst = encounters.length === 0;
    const stable = lastMeasured !== null && lastMeasured <= 3.2;
    const kind: NoteVisit['kind'] = isFirst ? 'outpatient_rheumatology' : stable && rng() < C.telephone_share ? 'telephone' : stable && rng() < C.nurse_visit_share ? 'nurse_followup' : 'outpatient_rheumatology';
    const who = kind === 'outpatient_rheumatology' ? doctorFor() : pick(rng, nurses);
    const at = clinicSlot(rng, t);
    const encId = `${sid}-ENC-${++encN}`;
    encounters.push({ id: encId, occurredAt: at.toISOString(), encounterType: kind, clinicianName: who.short, location: kind === 'telephone' ? 'Telephone' : location });

    // Labs a few days before (safety labs depend on adherence; CRP/ESR drawn with them or at the visit)
    const onDmard = dmardsOn().length > 0;
    let labsNote: string | null = null;
    let adverseEvent: string | null = null;
    const aeHere = onDmard && rng() < C.adverse_event_rate_per_year * 0.4;
    const mtxAe = aeHere && active.has('methotrexate') && rng() < 0.6;
    if (onDmard && rng() < A.lab_adherence) {
      const labAt = addDays(at, -between(rng, cfg.labs.draw_days_before_visit));
      labAt.setUTCHours(6, 30, 0, 0);
      const r = drawLabs(labAt, clamp((latent - 1.8) / 5, 0, 1), null, mtxAe);
      if (mtxAe) { adverseEvent = 'elevated transaminases'; labsNote = `ALT ${r.alt} µkat/L (raised).`; }
    }

    // Measurement
    const measuredTarget = latent + normal(rng, 0, D.measurement_noise_sd);
    const a = fractionFor(measuredTarget);
    const exam = kind !== 'telephone';
    const tjc = exam ? clamp(Math.round(Math.pow(a, 1.3) * 20 + normal(rng, 0, 0.8)), 0, 28) : null;
    const sjc = exam ? clamp(Math.round(Math.pow(a, 1.45) * 14 + normal(rng, 0, 0.7)), 0, 28) : null;
    const crp = round(clamp(Math.exp(normal(rng, 0.9 + a * 3.3, 0.25)), 0.6, 180), 1);
    const esr = clamp(Math.round(6 + a * 55 + normal(rng, 0, 6) + (sex === 'female' ? 4 : 0)), 2, 120);
    const pga = clamp(Math.round(a * 88 + normal(rng, 6, 6)), 0, 100);
    const ega = clamp(Math.round(a * 80 + normal(rng, 2, 7)), 0, 100);
    const das = exam ? computeDas28Crp(tjc!, sjc!, crp, pga) : null;
    const cdai = exam ? computeCdai(tjc!, sjc!, pga, ega) : null;
    // HAQ-DI is reported in steps of 0.125.
    const haqQ = round(Math.round(clamp(0.05 + a * 2.1 + normal(rng, 0, 0.22) + Math.max(0, ageAt(t) - 65) * 0.01, 0, 3) * 8) / 8, 3);
    const pain = clamp(Math.round(a * 75 + normal(rng, 8, 10)), 0, 100);
    const fatigue = clamp(Math.round(a * 65 + normal(rng, 15, 12)), 0, 100);
    if (exam) {
      obs(at, 'disease_activity', 'TJC28', tjc!, 'joints', encId);
      obs(at, 'disease_activity', 'SJC28', sjc!, 'joints', encId);
      obs(at, 'disease_activity', 'PGA', pga, 'mm', encId);
      obs(at, 'disease_activity', 'EGA', ega, 'mm', encId);
      obs(at, 'disease_activity', 'CRP', crp, 'mg/L', encId, [0, 5]);
      obs(at, 'disease_activity', 'ESR', esr, 'mm/h', encId, [0, sex === 'female' ? 28 : 20]);
      obs(at, 'disease_activity', 'DAS28-CRP', das!, 'score', encId);
      obs(at, 'disease_activity', 'CDAI', cdai!, 'score', encId);
      lastMeasured = das!;
      lastActivityVisit = at;
    }
    obs(at, 'pro', 'HAQ-DI', haqQ, 'score', encId);
    obs(at, 'pro', 'PAIN-VAS', pain, 'mm', encId);
    obs(at, 'pro', 'FATIGUE-VAS', fatigue, 'mm', encId);

    // Measured remission tracking (what the clinician sees)
    if (das !== null) measuredRemSince = das < 2.6 ? (measuredRemSince ?? at) : null;

    // ------------------------------------------------ clinician decision
    const metaBefore = [...active.values()].map((x) => ({ drug: x.drug, dose: x.stmt.dose, unit: x.stmt.doseUnit, freq: x.stmt.frequency, tapered: x.tapered }));
    let change: NoteVisit['change'] = null;
    let plan: NoteVisit['plan'] = 'continue';
    const m = das ?? lastMeasured ?? latent;
    const daysOnChange = lastChange ? days(lastChange, at) : 9999;

    const prescriber = kind === 'outpatient_rheumatology';
    if (prescriber && das !== null) aboveTargetVisits = das > 3.2 ? aboveTargetVisits + 1 : 0;
    // EULAR treat-to-target: adjust if no meaningful improvement by ~3 months, or target not reached by ~6 months
    // (persistently, so one bad visit in a stable patient does not escalate), or high activity.
    const improved = dasAtChange === null || m <= dasAtChange - 0.6;
    const persistent = m > 5.1 || (daysOnChange >= 150 && aboveTargetVisits >= 2) || (daysOnChange >= 80 && daysOnChange < 200 && !improved);
    if (!prescriber) {
      // Nurses and telephone reviews do not change treatment: active disease brings the next doctor's visit forward.
      plan = m > 3.2 ? 'reassess' : 'continue';
    } else if (mtxAe) {
      const mtx = active.get('methotrexate')!;
      if (mtx.level > 0) { const r = DRUGS.methotrexate!.full[mtx.level - 1]!; setRegimen('methotrexate', at, r, false, 'dose reduced: raised ALT', mtx.level - 1); change = { kind: 'increase', drug: 'methotrexate', detail: `${r.dose} mg weekly (reduced for raised ALT)` }; }
      else { stop('methotrexate', at, 'raised ALT'); start('leflunomide', at, 'replaces methotrexate (raised ALT)'); change = { kind: 'switch', drug: 'leflunomide', detail: '20 mg daily' }; }
      plan = 'escalate';
    } else if (!dmardsOn().length) {
      if (rng() < 0.06) { start('leflunomide', at, 'initial csDMARD (methotrexate contraindicated)'); change = { kind: 'start', drug: 'leflunomide', detail: '20 mg daily' }; }
      else { start('methotrexate', at, 'initial csDMARD'); change = { kind: 'start', drug: 'methotrexate', detail: '15 mg weekly with folic acid' }; }
      if (rng() < 0.65) { startGc(at, rng() < A.gc_persistence); }
      plan = 'escalate';
    } else if (m > 3.2) {
      const adv = advanced();
      if (lastTaper && adv?.tapered && adv.drug === lastTaper.drug && days(lastTaper.date, at) < 365 && rng() > A.inertia * 0.5) {
        setRegimen(adv.drug, at, DRUGS[adv.drug]!.full[0]!, false, 're-escalation: flare after dose reduction', 0);
        change = { kind: 're_escalate', drug: adv.drug };
        plan = 'escalate';
      } else if (daysOnChange >= C.min_days_on_therapy_before_change && persistent && rng() > A.inertia) {
        change = escalate(at);
        plan = 'escalate';
        if (!gc && rng() < 0.35) startGc(at, rng() < A.gc_persistence);
      } else plan = daysOnChange >= C.min_days_on_therapy_before_change ? 'reassess' : 'continue';
    } else {
      // At target
      if (gc && days(gc.started, at) > C.gc_bridge_days && !gc.persistent) { stopGc(at); change = { kind: 'gc_stop' }; }
      else if (gc && gc.persistent && gc.stmt.dose > 5 && rng() < 0.4) { const d = 5; end(gc.stmt, at); gc.stmt = newStmt('prednisolone', { dose: d, unit: 'mg', freq: 'daily', route: 'oral' }, at, { reason: 'glucocorticoid dose reduced' }); active.get('prednisolone')!.stmt = gc.stmt; change = { kind: 'gc_taper', detail: '5 mg daily' }; }
      const adv = advanced();
      const sustained = measuredRemSince && days(measuredRemSince, at) >= 168;
      const recentlyReviewed = adv && taperReview.has(adv.drug) && days(taperReview.get(adv.drug)!, at) < 365;
      if (adv && !adv.tapered && DRUGS[adv.drug]!.taper && sustained && !recentlyReviewed && (!lastTaper || days(lastTaper.date, at) > 540)) {
        if (rng() < A.taper_propensity) {
          const pre = z + F;
          const tr = DRUGS[adv.drug]!.taper!;
          setRegimen(adv.drug, at, tr, true, 'taper: sustained remission');
          // Patient-level flare propensity after tapering (config: disease.taper_flare_risk_factors).
          const RF = D.taper_flare_risk_factors;
          const remMonths = measuredRemSince ? days(measuredRemSince, at) / 30 : 0;
          const risk = (acpa ? RF.acpa_positive ?? 1 : RF.acpa_negative ?? 1) * (remMonths < 12 ? RF.remission_under_12_months ?? 1 : RF.remission_12_months_or_more ?? 1)
            * (active.has('methotrexate') || active.has('leflunomide') ? RF.csdmard_cotherapy ?? 1 : RF.no_csdmard_cotherapy ?? 1) * (smoker ? RF.smoker ?? 1 : 1);
          lastTaper = { date: at, drug: adv.drug, preLatent: pre, flareAt: null, flare12: false, risk };
          tapers.push({ date: at.toISOString(), drug: adv.drug, flareWithin12m: null });
          change = { kind: 'taper', drug: adv.drug, detail: `${tr.dose} mg ${tr.freq}` };
          plan = 'taper';
        } else if (rng() < C.tapering_review_documented_share) {
          taperReview.set(adv.drug, at);
          adv.stmt.taperingReviewAt = at.toISOString();
          plan = 'taper_review_declined';
        }
      }
    }
    if (change && !['gc_bridge', 'gc_stop', 'gc_taper', 'none'].includes(change.kind)) { dasAtChange = m; aboveTargetVisits = 0; }
    if (prescriber && change === null && aeHere && advanced() && JAKI.includes(advanced()!.drug)) {
      adverseEvent = 'herpes zoster';
      const adv = advanced()!;
      stop(adv.drug, at, 'adverse event (herpes zoster)');
      const next = nextAdvanced();
      if (next) { start(next, at, 'switch after adverse event'); change = { kind: 'switch', drug: next }; }
    } else if (!adverseEvent && aeHere && advanced() && rng() < 0.3) {
      adverseEvent = 'injection-site reaction, mild';
    }

    // Next visit
    const activeNow = m > 3.2 || plan === 'escalate' || plan === 'taper';
    let gap = between(rng, activeNow ? C.visit_interval_active_days : C.visit_interval_stable_days);
    if (!prescriber && m > 3.2) gap = between(rng, [21, 45]);
    if (!isFirst && rng() > A.visit_adherence) gap += between(rng, [45, 150]);
    if (archetype === 'lost_to_followup' && !lostSpellDone && days(diagnosis, at) > 420 && rng() < 0.35) { gap += between(rng, [240, 420]); lostSpellDone = true; }
    nextVisit = addDays(at, gap);

    // Note
    const authorShort = who.short;
    const lang: 'en' | 'sv' = rng() < cfg.notes.swedish_share ? 'sv' : 'en';
    const noteId = `${sid}-NOTE-${++noteN}`;
    const nv: NoteVisit = {
      noteId, date: at, kind, authorShort, lang, tjc, sjc, crp: exam || rng() < 0.5 ? crp : null, esr: exam ? esr : null, das28: das, cdai, haq: haqQ, painVas: pain,
      stiffnessMin: clamp(Math.round(a * 110 + normal(rng, 0, 12)), 0, 240), meds: metaBefore, change, plan, adverseEvent, labsNote, nextVisitWeeks: Math.max(2, Math.round(gap / 7)),
    };
    const written = writeNote(nv, rng, { omissionRate: cfg.notes.omission_rate, conflictRate: cfg.notes.conflict_rate, abbreviationRate: cfg.notes.abbreviation_rate });
    notes.push({ id: noteId, encounterId: encId, authoredAt: at.toISOString(), authorRole: kind === 'outpatient_rheumatology' ? 'rheumatologist' : 'specialist_nurse', authorName: who.name, language: lang, rawText: written.text });
    facts.push(...written.facts);
  };

  function startGc(at: Date, persistent: boolean) {
    start('prednisolone', at, persistent ? 'glucocorticoid (bridging)' : 'glucocorticoid bridge');
    const a = active.get('prednisolone')!;
    gc = { stmt: a.stmt, started: at, persistent };
  }
  function stopGc(at: Date) {
    if (!gc) return;
    stop('prednisolone', at, 'bridge completed');
    gc = null;
  }
  function nextAdvanced(): string | null {
    const avoidJak = C.jak_avoid_if_risk && jakRisk();
    const tnfi = TNFI.filter((d) => !tried.has(d));
    const other = OTHER_BIO.filter((d) => !tried.has(d));
    const jak = avoidJak ? [] : JAKI.filter((d) => !tried.has(d));
    const triedTnfi = TNFI.some((d) => tried.has(d));
    if (!triedTnfi) {
      const r = rng();
      if (r < 0.72 && tnfi.length) return pick(rng, tnfi);
      if (r < 0.86 && jak.length) return pick(rng, jak);
      return other.length ? pick(rng, other) : tnfi.length ? pick(rng, tnfi) : null;
    }
    const pool = [...other, ...jak, ...(rng() < 0.25 ? tnfi : [])];
    return pool.length ? pick(rng, pool) : null;
  }
  /** One step up the treat-to-target ladder. */
  function escalate(at: Date): NoteVisit['change'] {
    const adv = advanced();
    const mtx = active.get('methotrexate');
    if (!adv) {
      if (mtx && mtx.level < 2 && rng() < 0.8) {
        const r = DRUGS.methotrexate!.full[mtx.level + 1]!;
        setRegimen('methotrexate', at, r, false, 'dose increase: target not reached', mtx.level + 1);
        return { kind: 'increase', drug: 'methotrexate', detail: `${r.dose} mg weekly${r.route === 'sc' ? ' sc' : ''}` };
      }
      if (!tried.has('sulfasalazine') && rng() < 0.3) {
        start('sulfasalazine', at, 'triple therapy');
        start('hydroxychloroquine', at, 'triple therapy');
        return { kind: 'add', drug: 'sulfasalazine', detail: '+ hydroxychloroquine (triple therapy)' };
      }
      const next = nextAdvanced();
      if (!next) return null;
      start(next, at, 'advanced therapy: target not reached on csDMARD');
      return { kind: 'add', drug: next, detail: `${DRUGS[next]!.full[0]!.dose} mg ${DRUGS[next]!.full[0]!.freq}` };
    }
    const next = nextAdvanced();
    if (!next) return null;
    stop(adv.drug, at, 'insufficient response');
    start(next, at, `switch from ${adv.drug}: insufficient response`);
    return { kind: 'switch', drug: next, detail: `${DRUGS[next]!.full[0]!.dose} mg ${DRUGS[next]!.full[0]!.freq}` };
  }

  // ------------------------------------------------ the weekly loop
  let week = 0;
  while (cursor < ref) {
    const t = cursor;
    // Latent dynamics
    const sp = setPoint(t);
    const k = D.ar_pull_per_month * (7 / 30);
    z += k * (sp - z) + normal(rng, 0, D.monthly_noise_sd * Math.sqrt(7 / 30));
    if (!dmardsOn().length) base += D.untreated_drift_per_month * (7 / 30);
    const postTaper = lastTaper && days(lastTaper.date, t) < 365 && advanced()?.tapered;
    const hazard = (D.flare_rate_per_year / 52) * (postTaper ? D.post_taper_flare_multiplier * (lastTaper?.risk ?? 1) : 1) * (gc ? 0.5 : 1);
    if (rng() < hazard) F += Math.max(0.4, normal(rng, D.flare_magnitude_mean, 0.4));
    F *= Math.pow(1 - D.flare_decay_per_month, 7 / 30);
    const latent = clamp(z + F, 1.3, 8.2);
    if (week % 4 === 0) latentSeries.push({ date: t.toISOString().slice(0, 10), das28: round(latent, 2) });

    // Post-taper flare truth
    if (lastTaper) {
      const since = days(lastTaper.date, t);
      const flaring = latent >= lastTaper.preLatent + 0.6 && latent >= 2.6;
      if (flaring && since <= 180 && !lastTaper.flareAt) lastTaper.flareAt = new Date(t);
      if (flaring && since <= 365) lastTaper.flare12 = true;
      const rec = tapers.at(-1)!;
      if (since >= 365 && rec.flareWithin12m === null) rec.flareWithin12m = lastTaper.flare12 ? 1 : 0;
    }

    // Interim safety labs when visits are sparse
    const iv = interval();
    if (iv && dmardsOn().length && (!lastDraw || days(lastDraw, t) >= iv - 10) && rng() < 0.5 * A.lab_adherence ** 3) {
      const at = new Date(t); at.setUTCHours(6, 45, 0, 0);
      drawLabs(at, clamp((latent - 1.8) / 5, 0, 1), null);
    }

    // A glucocorticoid bridge ends on schedule unless the patient is glucocorticoid-dependent.
    if (gc && !gc.persistent && days(gc.started, t) >= C.gc_bridge_days) stopGc(new Date(t));

    if (t >= nextVisit) visit(t);

    // ------------------------------------------------ ground-truth labels (latent + true process)
    // Disease-activity states are sustained by definition: "target not reached" is the mean of the
    // last 12 weeks above the low-activity cut-off; "sustained remission" is 26 weeks with a mean in
    // remission and no week above low activity. (Labels v2; v1 used the single weekly value.)
    recentLatent.push(latent);
    if (recentLatent.length > 26) recentLatent.shift();
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const last12 = recentLatent.slice(-12);
    const sustainedAbove = last12.length === 12 && mean(last12) > 3.2;
    const sustainedRemission = recentLatent.length === 26 && mean(recentLatent) < 2.6 && Math.max(...recentLatent) < 3.2;
    const onDmard = dmardsOn().length > 0;
    const sinceChange = lastChange ? days(lastChange, t) : -1;
    track('R2', 'no_improvement', onDmard && sinceChange >= 75 && sinceChange < 180 && latent > 3.2 && latentAtChange - latent < 0.6, t, 'Latent activity not improved ≥0.6 within 3 months of a treatment change');
    track('R3', 'target_not_reached', onDmard && sinceChange >= 165 && sustainedAbove, t, 'Latent activity (12-week mean) above the low-activity target ≥6 months after the last treatment change');
    const adv = advanced();
    const reviewed = adv && taperReview.has(adv.drug) && days(taperReview.get(adv.drug)!, t) < 365;
    track('R4', 'tapering_candidate', !!adv && !adv.tapered && sustainedRemission && !reviewed, t, 'Sustained latent remission (26-week mean in remission, never above low activity) on full-dose advanced therapy without a tapering review');
    track('R5', 'gc_prolonged', !!gc && days(gc.started, t) > 90, t, 'Glucocorticoid continued beyond 90 days');
    const overdue = dmardsOn().some((a) => {
      const spec = mon.drugs[a.drug];
      return spec && days(a.started, t) >= Math.min(30, spec.interval_days) && (!lastDraw || days(lastDraw, t) > spec.interval_days);
    });
    track('R6', 'safety_labs_overdue', overdue, t, 'Safety labs not drawn within the monitoring interval of a current drug');
    track('R7', 'flare_after_taper', !!lastTaper?.flareAt && days(lastTaper.date, t) <= 365, t, 'Latent flare within 180 days after a dose reduction of advanced therapy');
    track('R8', 'followup_gap', !!lastActivityVisit && days(lastActivityVisit, t) > 210, t, 'No disease-activity assessment for more than 7 months');

    cursor = new Date(t.getTime() + WEEK);
    week++;
  }

  // Close label episodes still open at the reference date (they stay open: endDate null).
  // Future appointments within the horizon.
  const horizon = addDays(ref, C.appointments_horizon_days);
  if (nextVisit >= ref && nextVisit <= horizon) {
    const stable = lastMeasured !== null && lastMeasured <= 3.2;
    const kind: TimelineAppointment['kind'] = stable && rng() < C.nurse_visit_share ? 'nurse' : stable && rng() < C.telephone_share ? 'telephone' : 'rheumatologist';
    const who = kind === 'rheumatologist' ? doctorFor() : pick(rng, nurses);
    appointments.push({ id: `${sid}-APT-1`, startsAt: clinicSlot(rng, nextVisit).toISOString(), minutes: kind === 'rheumatologist' ? 30 : 20, kind, clinicianKey: who.key, reason: stable ? 'Routine follow-up' : 'Follow-up: disease activity review' });
  } else if (nextVisit < ref) {
    // Overdue: offer a slot in the coming days.
    const who = doctorFor();
    appointments.push({ id: `${sid}-APT-1`, startsAt: clinicSlot(rng, addDays(ref, between(rng, [1, C.appointments_horizon_days]))).toISOString(), minutes: 30, kind: 'rheumatologist', clinicianKey: who.key, reason: 'Overdue follow-up' });
  }

  const tapersOut = tapers;
  return {
    id: sid,
    syntheticId: sid,
    givenName,
    familyName,
    birthDate: birth.toISOString().slice(0, 10),
    sex,
    region,
    diagnosisDate: diagnosis.toISOString().slice(0, 10),
    rfPositive: rf,
    acpaPositive: acpa,
    smoker,
    comorbidities,
    archetype,
    primaryClinicianKey: primary,
    encounters,
    observations,
    medications,
    notes,
    appointments,
    groundTruth: {
      archetype,
      labels,
      expectedNoteFacts: facts,
      latent: latentSeries,
      tapers: tapersOut,
      flareWithin12mAfterTaper: tapersOut[0]?.flareWithin12m ?? null,
      taperedCohort: tapersOut.length > 0,
    },
  };
}
