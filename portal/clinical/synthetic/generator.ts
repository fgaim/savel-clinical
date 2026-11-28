/**
 * Deterministic Synthetic Rheumatoid Arthritis Cohort Generator (Section 4.1).
 * Synthetic data only — never uses real patient data.
 * Generates 200-1,000 reproducible RA patients with 2-8 years of longitudinal follow-up,
 * realistic scores (DAS28-CRP, CDAI, HAQ-DI), medications, safety labs, messy clinical notes,
 * and separate ground-truth labels for evaluation.
 */
import { loadSyntheticConfig, type SyntheticCohortConfig } from '@/clinical/config-loader';
import type {
  DrugClass,
  GroundTruthFlag,
  GroundTruthNoteFact,
  PatientTimelineSnapshot,
  TimelineEncounter,
  TimelineMedication,
  TimelineNote,
  TimelineObservation,
} from '@/clinical/types';

const FEMALE_NAMES = ['Astrid', 'Karin', 'Linnea', 'Ingrid', 'Sofia', 'Eva', 'Hanna', 'Maja', 'Birgitta', 'Helena', 'Sara', 'Anna', 'Kerstin', 'Maria', 'Ebba', 'Klara'];
const MALE_NAMES = ['Erik', 'Lars', 'Anders', 'Johan', 'Per', 'Mikael', 'Henrik', 'Fredrik', 'Oskar', 'Nils', 'Sven', 'Magnus', 'Gustav', 'Viktor'];
const FAMILY_NAMES = ['Andersson', 'Johansson', 'Karlsson', 'Nilsson', 'Eriksson', 'Larsson', 'Olsson', 'Persson', 'Svensson', 'Gustafsson', 'Lindberg', 'Lindqvist', 'Bergström', 'Holm', 'Ekström', 'Nyström'];
const CLINICIANS = ['Dr. E. Lindholm', 'Dr. M. Sjöberg', 'Dr. A. Norberg', 'RN K. Forsberg', 'Dr. H. Engström', 'RN L. Berg'];
const COMORBIDITIES = ['hypertension', 'cardiovascular_disease', 'type2_diabetes', 'osteoporosis', 'prior_malignancy', 'hypothyroidism'];

const BDMARDS = [
  { name: 'adalimumab', dose: 40, unit: 'mg/2wk', freq: 'biweekly', route: 'sc' },
  { name: 'etanercept', dose: 50, unit: 'mg/wk', freq: 'weekly', route: 'sc' },
  { name: 'tocilizumab', dose: 162, unit: 'mg/wk', freq: 'weekly', route: 'sc' },
  { name: 'abatacept', dose: 125, unit: 'mg/wk', freq: 'weekly', route: 'sc' },
] as const;

const TSDMARDS = [
  { name: 'tofacitinib', dose: 5, unit: 'mg BID', freq: 'daily', route: 'oral' },
  { name: 'baricitinib', dose: 4, unit: 'mg/day', freq: 'daily', route: 'oral' },
  { name: 'upadacitinib', dose: 15, unit: 'mg/day', freq: 'daily', route: 'oral' },
] as const;

/** Seeded mulberry32 PRNG for 100% reproducible synthetic cohorts. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 86_400_000);
}

/** Standard DAS28-CRP formula from TJC28, SJC28, CRP (mg/L), and PGA (0-100 mm). */
export function computeDas28Crp(tjc28: number, sjc28: number, crpMgL: number, pgaMm: number): number {
  const val =
    0.56 * Math.sqrt(Math.max(0, tjc28)) +
    0.28 * Math.sqrt(Math.max(0, sjc28)) +
    0.36 * Math.log(Math.max(0, crpMgL) + 1) +
    0.014 * Math.max(0, Math.min(100, pgaMm)) +
    0.96;
  return Math.round(val * 100) / 100;
}

/** Standard CDAI formula from TJC28, SJC28, PGA (0-10 cm), and EGA (0-10 cm). */
export function computeCdai(tjc28: number, sjc28: number, pgaMm: number, egaMm: number): number {
  return Math.round((tjc28 + sjc28 + pgaMm / 10 + egaMm / 10) * 10) / 10;
}

function pickScenario(rng: () => number, weights: Record<string, number>): string {
  const entries = Object.entries(weights);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r <= 0) return k;
  }
  return entries[0]![0];
}

function metricsForState(rng: () => number, state: 'remission' | 'low' | 'moderate' | 'high') {
  if (state === 'remission') {
    const tjc = rng() < 0.7 ? 0 : 1;
    const sjc = rng() < 0.8 ? 0 : 1;
    const crp = Math.round((1 + rng() * 3.5) * 10) / 10;
    const pga = Math.round(5 + rng() * 15);
    const ega = Math.round(5 + rng() * 12);
    return { tjc, sjc, crp, esr: Math.round(6 + rng() * 10), pga, ega, haq: Math.round((0.1 + rng() * 0.35) * 100) / 100 };
  }
  if (state === 'low') {
    const tjc = 1 + Math.floor(rng() * 2);
    const sjc = 1 + Math.floor(rng() * 2);
    const crp = Math.round((4 + rng() * 6) * 10) / 10;
    const pga = Math.round(20 + rng() * 18);
    const ega = Math.round(18 + rng() * 15);
    return { tjc, sjc, crp, esr: Math.round(14 + rng() * 12), pga, ega, haq: Math.round((0.4 + rng() * 0.4) * 100) / 100 };
  }
  if (state === 'moderate') {
    const tjc = 4 + Math.floor(rng() * 5);
    const sjc = 3 + Math.floor(rng() * 4);
    const crp = Math.round((12 + rng() * 18) * 10) / 10;
    const pga = Math.round(45 + rng() * 22);
    const ega = Math.round(40 + rng() * 20);
    return { tjc, sjc, crp, esr: Math.round(25 + rng() * 20), pga, ega, haq: Math.round((0.9 + rng() * 0.6) * 100) / 100 };
  }
  // high
  const tjc = 10 + Math.floor(rng() * 8);
  const sjc = 7 + Math.floor(rng() * 6);
  const crp = Math.round((30 + rng() * 35) * 10) / 10;
  const pga = Math.round(68 + rng() * 25);
  const ega = Math.round(62 + rng() * 25);
  return { tjc, sjc, crp, esr: Math.round(45 + rng() * 30), pga, ega, haq: Math.round((1.5 + rng() * 0.9) * 100) / 100 };
}

export function generateSyntheticCohort(
  count?: number,
  seed?: number,
  referenceDate = new Date('2026-11-28T00:00:00Z'),
  cfg?: SyntheticCohortConfig,
): PatientTimelineSnapshot[] {
  const conf = cfg ?? loadSyntheticConfig();
  const n = count ?? conf.default_cohort_size;
  const rng = mulberry32(seed ?? conf.default_seed);
  const patients: PatientTimelineSnapshot[] = [];

  for (let i = 1; i <= n; i++) {
    const syntheticId = `SYN-RA-${String(i).padStart(4, '0')}`;
    const sex: 'female' | 'male' = rng() < conf.realism_parameters.female_share ? 'female' : 'male';
    const givenName = pick(rng, sex === 'female' ? FEMALE_NAMES : MALE_NAMES);
    const familyName = pick(rng, FAMILY_NAMES);
    const age = 28 + Math.floor(rng() * 52);
    const birthDate = addDays(referenceDate, -(age * 365 + Math.floor(rng() * 300)));
    const followupYears = conf.followup_years_min + Math.floor(rng() * (conf.followup_years_max - conf.followup_years_min + 1));
    const diagnosisDate = addDays(referenceDate, -(followupYears * 365 + Math.floor(rng() * 365)));
    const region = pick(rng, conf.regions);
    const rfPositive = rng() < conf.realism_parameters.rf_positive_share;
    const acpaPositive = rng() < conf.realism_parameters.acpa_positive_share;
    const comorbCount = rng() < 0.45 ? 0 : rng() < 0.8 ? 1 : 2;
    const comorbidities: string[] = [];
    for (let c = 0; c < comorbCount; c++) {
      const candidate = pick(rng, COMORBIDITIES);
      if (!comorbidities.includes(candidate)) comorbidities.push(candidate);
    }

    const scenarioTag = pickScenario(rng, conf.scenario_weights);
    const encounters: TimelineEncounter[] = [];
    const observations: TimelineObservation[] = [];
    const medications: TimelineMedication[] = [];
    const notes: TimelineNote[] = [];
    const expectedFlags: GroundTruthFlag[] = [];
    const expectedNoteFacts: GroundTruthNoteFact[] = [];

    let obsIdx = 1;
    let medIdx = 1;
    let encIdx = 1;
    let noteIdx = 1;

    const addMed = (m: Omit<TimelineMedication, 'id'>) => {
      const id = `${syntheticId}-MED-${medIdx++}`;
      medications.push({ id, ...m });
      return id;
    };

    const addVisit = (
      date: Date,
      state: 'remission' | 'low' | 'moderate' | 'high',
      opts: {
        includeSafetyLabs?: boolean;
        includeActivityScores?: boolean;
        noteExtra?: string;
        conflictText?: string;
        conflictFact?: Omit<GroundTruthNoteFact, 'noteId'>;
        medSummary?: string;
        planText?: string;
      } = {},
    ) => {
      const encId = `${syntheticId}-ENC-${encIdx++}`;
      const clinicianName = pick(rng, CLINICIANS);
      const iso = date.toISOString();
      encounters.push({
        id: encId,
        occurredAt: iso,
        encounterType: clinicianName.startsWith('RN') ? 'nurse_followup' : 'outpatient_rheumatology',
        clinicianName,
        location: `${region} Rheumatology Clinic`,
      });

      const m = metricsForState(rng, state);
      const das28 = computeDas28Crp(m.tjc, m.sjc, m.crp, m.pga);
      const cdai = computeCdai(m.tjc, m.sjc, m.pga, m.ega);

      if (opts.includeActivityScores !== false) {
        const pushObs = (category: TimelineObservation['category'], code: string, valueNum: number, unit: string) => {
          observations.push({
            id: `${syntheticId}-OBS-${obsIdx++}`,
            encounterId: encId,
            observedAt: iso,
            category,
            code,
            valueNum,
            unit,
            source: 'synthetic_ehr',
            provenance: 'structured_record',
          });
        };
        pushObs('disease_activity', 'TJC28', m.tjc, 'joints');
        pushObs('disease_activity', 'SJC28', m.sjc, 'joints');
        pushObs('disease_activity', 'PGA', m.pga, 'mm');
        pushObs('disease_activity', 'CRP', m.crp, 'mg/L');
        pushObs('disease_activity', 'ESR', m.esr, 'mm/h');
        pushObs('disease_activity', 'DAS28-CRP', das28, 'score');
        pushObs('disease_activity', 'CDAI', cdai, 'score');
        pushObs('pro', 'HAQ-DI', m.haq, 'score');
        pushObs('pro', 'PAIN-VAS', Math.min(100, Math.round(m.pga + (rng() * 10 - 5))), 'mm');
        pushObs('pro', 'FATIGUE-VAS', Math.min(100, Math.round(m.pga * 0.9 + rng() * 15)), 'mm');
      }

      if (opts.includeSafetyLabs !== false) {
        const labDate = addDays(date, -3).toISOString();
        const pushLab = (code: string, valueNum: number, unit: string) => {
          observations.push({
            id: `${syntheticId}-OBS-${obsIdx++}`,
            encounterId: encId,
            observedAt: labDate,
            category: 'safety_lab',
            code,
            valueNum,
            unit,
            source: 'synthetic_lab_export',
            provenance: 'structured_record',
          });
        };
        pushLab('CBC', Math.round((5.2 + rng() * 3.1) * 10) / 10, '10^9/L');
        pushLab('ALT', Math.round((0.35 + rng() * 0.45) * 100) / 100, 'µkat/L');
        pushLab('CREATININE', Math.round(62 + rng() * 28), 'µmol/L');
      }

      const lang: 'en' | 'sv' = rng() < conf.realism_parameters.swedish_note_share ? 'sv' : 'en';
      const noteId = `${syntheticId}-NOTE-${noteIdx++}`;
      const stiffness = state === 'remission' ? 'minimal (<10 min)' : state === 'low' ? '~20 min' : state === 'moderate' ? '45-60 min' : '>90 min';
      const baseNote =
        lang === 'sv'
          ? `Reumatologbesök (${iso.slice(0, 10)}). Morgonstelhet ${stiffness}. Ledstatus: TJC28 ${m.tjc}, SJC28 ${m.sjc}. CRP ${m.crp} mg/L, DAS28-CRP ${das28}. Aktuell behandling: ${opts.medSummary ?? 'MTX 15 mg/v'}. ${opts.noteExtra ?? ''} ${opts.conflictText ?? ''} Plan: ${opts.planText ?? 'Fortsatt uppföljning enligt rutin.'}`
          : `Rheumatology follow-up (${iso.slice(0, 10)}). Morning stiffness ${stiffness}. Joint exam: TJC28 ${m.tjc}, SJC28 ${m.sjc}. CRP ${m.crp} mg/L, DAS28-CRP ${das28}. Current meds: ${opts.medSummary ?? 'MTX 15 mg/wk'}. ${opts.noteExtra ?? ''} ${opts.conflictText ?? ''} Plan: ${opts.planText ?? 'Continue current regimen and routine labs.'}`;

      notes.push({
        id: noteId,
        encounterId: encId,
        authoredAt: iso,
        authorRole: clinicianName.startsWith('RN') ? 'specialist_nurse' : 'rheumatologist',
        language: lang,
        rawText: baseNote.replace(/\s+/g, ' ').trim(),
      });

      expectedNoteFacts.push({
        noteId,
        factType: 'joint_count',
        field: 'TJC28',
        value: String(m.tjc),
        isConflict: false,
      });
      if (opts.conflictFact) {
        expectedNoteFacts.push({ noteId, ...opts.conflictFact });
      }

      return { encId, das28, cdai };
    };

    // Build longitudinal trajectory (6-10 visits spanning 2-4 years leading up to referenceDate)
    const startOffsetDays = -(followupYears * 365);
    const hasConflict = rng() < conf.realism_parameters.note_conflict_rate;
    const conflictSpec = hasConflict
      ? {
          conflictText: 'Patient reports self-reducing methotrexate to 10 mg/wk due to mild nausea.',
          conflictFact: {
            factType: 'medication_change' as const,
            field: 'methotrexate_dose',
            value: '10 mg/wk',
            isConflict: true,
          },
        }
      : {};

    let taperedCohort = false;
    let flareWithin12mAfterTaper: number | null = null;

    if (scenarioTag === 'under_treated') {
      // Started MTX 240 days ago, still moderate/high activity without escalation -> R3
      addMed({
        drugName: 'methotrexate',
        drugClass: 'csDMARD',
        dose: 15,
        doseUnit: 'mg/wk',
        frequency: 'weekly',
        route: 'oral',
        startDate: addDays(referenceDate, -240).toISOString(),
        endDate: null,
        status: 'active',
        isFullDose: true,
        source: 'synthetic_ehr',
      });
      addVisit(addDays(referenceDate, -420), 'high', { medSummary: 'Initiating MTX 15 mg/wk' });
      addVisit(addDays(referenceDate, -240), 'moderate', { medSummary: 'MTX 15 mg/wk' });
      addVisit(addDays(referenceDate, -140), 'moderate', { medSummary: 'MTX 15 mg/wk' });
      addVisit(addDays(referenceDate, -25), 'moderate', {
        medSummary: 'MTX 15 mg/wk',
        noteExtra: 'Persistent wrist and MCP synovitis.',
        ...conflictSpec,
      });
      expectedFlags.push({ ruleId: 'R3', onsetDate: addDays(referenceDate, -75).toISOString(), reason: 'Persistent moderate/high activity >= 6m on MTX' });
    } else if (scenarioTag === 'tapering_candidate') {
      // Sustained remission >= 12 months on full-dose bDMARD or tsDMARD, no tapering review -> R4
      const useJak = rng() < 0.3;
      const adv = useJak ? pick(rng, TSDMARDS) : pick(rng, BDMARDS);
      const drugClass: DrugClass = useJak ? 'tsDMARD' : 'bDMARD';
      addMed({
        drugName: 'methotrexate',
        drugClass: 'csDMARD',
        dose: 15,
        doseUnit: 'mg/wk',
        frequency: 'weekly',
        route: 'oral',
        startDate: addDays(referenceDate, startOffsetDays).toISOString(),
        endDate: null,
        status: 'active',
        isFullDose: true,
        source: 'synthetic_ehr',
      });
      addMed({
        drugName: adv.name,
        drugClass,
        dose: adv.dose,
        doseUnit: adv.unit,
        frequency: adv.freq,
        route: adv.route,
        startDate: addDays(referenceDate, -540).toISOString(),
        endDate: null,
        status: 'active',
        isFullDose: true,
        taperingReviewAt: null,
        source: 'synthetic_ehr',
      });
      addVisit(addDays(referenceDate, -540), 'moderate', { medSummary: `MTX 15 mg/wk + ${adv.name} ${adv.dose} ${adv.unit}` });
      addVisit(addDays(referenceDate, -360), 'remission', { medSummary: `MTX 15 mg/wk + ${adv.name} ${adv.dose} ${adv.unit}` });
      addVisit(addDays(referenceDate, -190), 'remission', { medSummary: `MTX 15 mg/wk + ${adv.name} ${adv.dose} ${adv.unit}` });
      addVisit(addDays(referenceDate, -30), 'remission', {
        medSummary: `MTX 15 mg/wk + ${adv.name} ${adv.dose} ${adv.unit}`,
        noteExtra: 'Feeling well, no active synovitis.',
        ...conflictSpec,
      });
      expectedFlags.push({ ruleId: 'R4', onsetDate: addDays(referenceDate, -180).toISOString(), reason: 'Sustained remission >= 6m on full-dose advanced therapy' });
      taperedCohort = true;
      flareWithin12mAfterTaper = 0;
    } else if (scenarioTag === 'flare_after_taper') {
      // Was in remission on biologic, tapered 90 days ago, now flaring -> R7
      const adv = pick(rng, BDMARDS);
      addMed({
        drugName: 'methotrexate',
        drugClass: 'csDMARD',
        dose: 15,
        doseUnit: 'mg/wk',
        frequency: 'weekly',
        route: 'oral',
        startDate: addDays(referenceDate, startOffsetDays).toISOString(),
        endDate: null,
        status: 'active',
        isFullDose: true,
        source: 'synthetic_ehr',
      });
      addMed({
        drugName: adv.name,
        drugClass: 'bDMARD',
        dose: adv.dose,
        doseUnit: adv.unit,
        frequency: adv.freq,
        route: adv.route,
        startDate: addDays(referenceDate, -600).toISOString(),
        endDate: addDays(referenceDate, -90).toISOString(),
        status: 'stopped',
        isFullDose: true,
        changeReason: 'tapered_after_sustained_remission',
        source: 'synthetic_ehr',
      });
      addMed({
        drugName: adv.name,
        drugClass: 'bDMARD',
        dose: Math.round(adv.dose / 2),
        doseUnit: adv.unit,
        frequency: 'spaced_interval',
        route: adv.route,
        startDate: addDays(referenceDate, -90).toISOString(),
        endDate: null,
        status: 'tapered',
        isFullDose: false,
        taperingReviewAt: addDays(referenceDate, -90).toISOString(),
        changeReason: 'dose_reduction_remission',
        source: 'synthetic_ehr',
      });
      addVisit(addDays(referenceDate, -420), 'remission', { medSummary: `MTX + ${adv.name} full dose` });
      addVisit(addDays(referenceDate, -240), 'remission', { medSummary: `MTX + ${adv.name} full dose` });
      addVisit(addDays(referenceDate, -95), 'remission', { medSummary: `MTX + ${adv.name} — spacing interval`, planText: 'Taper biologic spacing after sustained remission.' });
      addVisit(addDays(referenceDate, -15), 'moderate', {
        medSummary: `MTX + ${adv.name} tapered`,
        noteExtra: 'Recurrent joint swelling and morning stiffness since dose spacing.',
        ...conflictSpec,
      });
      expectedFlags.push({ ruleId: 'R7', onsetDate: addDays(referenceDate, -15).toISOString(), reason: 'Disease activity rose after biologic taper' });
      taperedCohort = true;
      flareWithin12mAfterTaper = 1;
    } else if (scenarioTag === 'safety_overdue') {
      // On MTX or tofacitinib with no labs for > 130 days -> R6
      const useJak = rng() < 0.4;
      const drug = useJak ? 'tofacitinib' : 'methotrexate';
      addMed({
        drugName: drug,
        drugClass: useJak ? 'tsDMARD' : 'csDMARD',
        dose: useJak ? 5 : 20,
        doseUnit: useJak ? 'mg BID' : 'mg/wk',
        frequency: useJak ? 'daily' : 'weekly',
        route: 'oral',
        startDate: addDays(referenceDate, -400).toISOString(),
        endDate: null,
        status: 'active',
        isFullDose: true,
        source: 'synthetic_ehr',
      });
      addVisit(addDays(referenceDate, -300), 'low', { includeSafetyLabs: true, medSummary: drug });
      addVisit(addDays(referenceDate, -155), 'low', { includeSafetyLabs: true, medSummary: drug });
      addVisit(addDays(referenceDate, -20), 'low', {
        includeSafetyLabs: false,
        medSummary: drug,
        noteExtra: 'Patient missed lab appointment prior to visit.',
        ...conflictSpec,
      });
      expectedFlags.push({ ruleId: 'R6', onsetDate: addDays(referenceDate, -65).toISOString(), reason: `Safety labs overdue for ${drug}` });
    } else if (scenarioTag === 'gc_exposure') {
      // Ongoing prednisolone for 160 days -> R5
      addMed({
        drugName: 'methotrexate',
        drugClass: 'csDMARD',
        dose: 15,
        doseUnit: 'mg/wk',
        frequency: 'weekly',
        route: 'oral',
        startDate: addDays(referenceDate, -450).toISOString(),
        endDate: null,
        status: 'active',
        isFullDose: true,
        source: 'synthetic_ehr',
      });
      addMed({
        drugName: 'prednisolone',
        drugClass: 'glucocorticoid',
        dose: 7.5,
        doseUnit: 'mg/day',
        frequency: 'daily',
        route: 'oral',
        startDate: addDays(referenceDate, -160).toISOString(),
        endDate: null,
        status: 'active',
        isFullDose: true,
        source: 'synthetic_ehr',
      });
      addVisit(addDays(referenceDate, -280), 'moderate', { medSummary: 'MTX 15 mg/wk' });
      addVisit(addDays(referenceDate, -160), 'moderate', { medSummary: 'MTX 15 mg/wk + prednisolone 7.5 mg/day bridging' });
      addVisit(addDays(referenceDate, -25), 'low', {
        medSummary: 'MTX 15 mg/wk + prednisolone 7.5 mg/day',
        noteExtra: 'Still on daily prednisolone bridging.',
        ...conflictSpec,
      });
      expectedFlags.push({ ruleId: 'R5', onsetDate: addDays(referenceDate, -70).toISOString(), reason: 'Ongoing glucocorticoid > 90 days' });
    } else if (scenarioTag === 'data_gap') {
      // Last DAS28/CDAI > 250 days ago -> R8
      addMed({
        drugName: 'hydroxychloroquine',
        drugClass: 'csDMARD',
        dose: 200,
        doseUnit: 'mg/day',
        frequency: 'daily',
        route: 'oral',
        startDate: addDays(referenceDate, -500).toISOString(),
        endDate: null,
        status: 'active',
        isFullDose: true,
        source: 'synthetic_ehr',
      });
      addVisit(addDays(referenceDate, -480), 'low', { medSummary: 'HCQ 200 mg/day' });
      addVisit(addDays(referenceDate, -260), 'remission', { medSummary: 'HCQ 200 mg/day' });
      expectedFlags.push({ ruleId: 'R8', onsetDate: addDays(referenceDate, -50).toISOString(), reason: 'No disease-activity score for > 210 days' });
    } else {
      // stable_remission (clean control — should only trigger R1 INFO)
      const tapered = rng() < 0.4;
      addMed({
        drugName: 'methotrexate',
        drugClass: 'csDMARD',
        dose: 15,
        doseUnit: 'mg/wk',
        frequency: 'weekly',
        route: 'oral',
        startDate: addDays(referenceDate, startOffsetDays).toISOString(),
        endDate: null,
        status: 'active',
        isFullDose: true,
        source: 'synthetic_ehr',
      });
      if (tapered) {
        const adv = pick(rng, BDMARDS);
        addMed({
          drugName: adv.name,
          drugClass: 'bDMARD',
          dose: Math.round(adv.dose / 2),
          doseUnit: adv.unit,
          frequency: 'spaced_interval',
          route: adv.route,
          startDate: addDays(referenceDate, -240).toISOString(),
          endDate: null,
          status: 'tapered',
          isFullDose: false,
          taperingReviewAt: addDays(referenceDate, -240).toISOString(),
          source: 'synthetic_ehr',
        });
        taperedCohort = true;
        flareWithin12mAfterTaper = 0;
      }
      addVisit(addDays(referenceDate, -420), 'low', { medSummary: 'MTX 15 mg/wk' });
      addVisit(addDays(referenceDate, -240), 'remission', { medSummary: 'MTX 15 mg/wk' });
      addVisit(addDays(referenceDate, -40), 'remission', {
        medSummary: 'MTX 15 mg/wk',
        noteExtra: 'Stable clinical remission.',
        ...conflictSpec,
      });
    }

    patients.push({
      id: syntheticId,
      syntheticId,
      givenName,
      familyName,
      birthDate: birthDate.toISOString().slice(0, 10),
      sex,
      region,
      diagnosisDate: diagnosisDate.toISOString().slice(0, 10),
      rfPositive,
      acpaPositive,
      comorbidities,
      scenarioTag,
      encounters,
      observations,
      medications,
      notes,
      groundTruth: {
        scenarioTag,
        expectedFlags,
        expectedNoteFacts,
        taperedCohort,
        flareWithin12mAfterTaper,
      },
    });
  }

  return patients;
}
