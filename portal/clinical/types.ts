/**
 * Canonical FHIR-aligned clinical data types (spec §4.1–4.5).
 * Pure types with zero platform/DB coupling, so the simulator, rules, extraction, summaries and
 * evaluation share one contract. FHIR mapping: Patient, Encounter, Observation,
 * MedicationStatement, DocumentReference (notes), Appointment, QuestionnaireResponse.
 */

export type DrugClass = 'csDMARD' | 'glucocorticoid' | 'bDMARD' | 'tsDMARD';
export type FlagSeverity = 'INFO' | 'AMBER' | 'RED';
export type DiseaseActivityCategory = 'remission' | 'low' | 'moderate' | 'high' | 'unknown';
export type Archetype = 'typical' | 'under_treated' | 'over_treated' | 'gc_dependent' | 'lab_nonadherent' | 'lost_to_followup' | 'refractory';

export interface TimelineEncounter {
  id: string;
  occurredAt: string; // ISO timestamp
  encounterType: 'outpatient_rheumatology' | 'nurse_followup' | 'telephone' | string;
  clinicianName: string;
  location: string;
  summary?: string;
}

export interface TimelineObservation {
  id: string;
  encounterId?: string | null;
  observedAt: string;
  /** screening, immunization, reproductive and drug_level: safety and prevention data (clinical/safety.ts, rules R9–R12). */
  category: 'disease_activity' | 'pro' | 'safety_lab' | 'screening' | 'immunization' | 'reproductive' | 'drug_level';
  code: string;
  valueNum: number | null;
  valueText?: string | null;
  unit?: string | null;
  refLow?: number | null;
  refHigh?: number | null;
  source: string;
  provenance: string;
}

export interface TimelineMedication {
  id: string;
  drugName: string;
  drugClass: DrugClass;
  dose: number;
  doseUnit: string;
  frequency: string;
  route: string;
  startDate: string;
  endDate?: string | null;
  /** Regimen type: active (full regimen), tapered (reduced dose or spacing), stopped (drug discontinued). */
  status: 'active' | 'tapered' | 'stopped';
  isFullDose: boolean;
  taperingReviewAt?: string | null;
  changeReason?: string | null;
  source: string;
}

export interface TimelineNote {
  id: string;
  encounterId?: string | null;
  authoredAt: string;
  authorRole: string;
  authorName?: string | null;
  language: 'en' | 'sv';
  rawText: string;
}

export interface TimelineAppointment {
  id: string;
  startsAt: string;
  minutes: number;
  kind: 'rheumatologist' | 'nurse' | 'telephone' | 'lab';
  clinicianKey: string | null;
  reason: string;
}

/** Facts a note states, as the generator wrote them (evaluation ground truth for extraction). */
export type FactType = 'joint_count' | 'lab_value' | 'score' | 'medication' | 'medication_change' | 'symptom' | 'adverse_event' | 'plan';

export interface GroundTruthNoteFact {
  noteId: string;
  factType: FactType;
  field: string;
  value: string;
  /** The note contradicts the structured record here (the record holds `recordValue`). */
  isConflict: boolean;
  recordValue?: string;
}

/**
 * A labelled episode from the latent simulation, keyed by the rule it should prompt. Computed from
 * the true (latent) disease state and the true care process, never from the rules engine, so the
 * evaluation measures the rules instead of restating them.
 */
export interface GroundTruthLabel {
  ruleId: 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'R9' | 'R10' | 'R11' | 'R12';
  key: string;
  onsetDate: string;
  endDate: string | null; // null: still true at the reference date
  reason: string;
}

export interface PatientGroundTruth {
  archetype: Archetype;
  labels: GroundTruthLabel[];
  expectedNoteFacts: GroundTruthNoteFact[];
  /** Latent DAS28-CRP, monthly: what measurements are noisy observations of. */
  latent: { date: string; das28: number }[];
  /** Each dose reduction of advanced therapy, and whether a flare followed within 12 months (risk-model target). */
  tapers: { date: string; drug: string; flareWithin12m: 0 | 1 | null }[];
  /** Backward compatible: the first taper's outcome. */
  flareWithin12mAfterTaper: number | null;
  taperedCohort: boolean;
}

export interface PatientTimelineSnapshot {
  id: string;
  syntheticId: string;
  givenName: string;
  familyName: string;
  birthDate: string;
  sex: 'female' | 'male';
  region: string;
  diagnosisDate: string;
  rfPositive: boolean;
  acpaPositive: boolean;
  smoker?: boolean;
  comorbidities: string[];
  archetype: Archetype | string;
  primaryClinicianKey?: string | null;
  encounters: TimelineEncounter[];
  observations: TimelineObservation[];
  medications: TimelineMedication[];
  notes: TimelineNote[];
  appointments?: TimelineAppointment[];
  groundTruth?: PatientGroundTruth;
}

export interface EvaluatedFlag {
  ruleId: string;
  ruleVersion: string;
  ruleName: string;
  ruleValidationStatus: string;
  severity: FlagSeverity;
  title: string;
  promptForReview: string;
  citationKey: string;
  citationText: string;
  triggeringEventIds: string[];
  computedValues: Record<string, string | number | boolean | null>;
  /** When the condition first held, from the data (for lead-time evaluation and display). */
  onsetAt?: string | null;
}

export interface ExtractedFactCandidate {
  noteId: string;
  factType: FactType;
  field: string;
  value: string;
  unit?: string | null;
  sourceSpanStart: number;
  sourceSpanEnd: number;
  sourceQuote: string;
  confidence: number;
  conflictStatus: 'NONE' | 'CONFLICT';
  conflictDetail?: string | null;
}

/** The synthetic care team: keys the simulator assigns, mapped to user accounts by the seed. */
export const CARE_TEAM = [
  { key: 'clin-lindholm', name: 'Dr. Astrid Lindholm', short: 'Dr. A. Lindholm', role: 'CLINICIAN', title: 'Consultant rheumatologist', email: 'astrid.lindholm@clinical.savel.ai', share: 0.34 },
  { key: 'clin-sjoberg', name: 'Dr. Mikael Sjöberg', short: 'Dr. M. Sjöberg', role: 'CLINICIAN', title: 'Rheumatologist', email: 'mikael.sjoberg@clinical.savel.ai', share: 0.24 },
  { key: 'clin-norberg', name: 'Dr. Amira Norberg', short: 'Dr. A. Norberg', role: 'CLINICIAN', title: 'Rheumatologist (ST)', email: 'amira.norberg@clinical.savel.ai', share: 0.22 },
  { key: 'lead-engstrom', name: 'Dr. Helena Engström', short: 'Dr. H. Engström', role: 'CLINICAL_LEAD', title: 'Clinical lead, rheumatology', email: 'helena.engstrom@clinical.savel.ai', share: 0.2 },
  { key: 'nurse-berg', name: 'Lena Berg', short: 'RN L. Berg', role: 'NURSE', title: 'Specialist nurse, rheumatology', email: 'lena.berg@clinical.savel.ai', share: 0 },
  { key: 'nurse-forsberg', name: 'Karin Forsberg', short: 'RN K. Forsberg', role: 'NURSE', title: 'Specialist nurse, rheumatology', email: 'karin.forsberg@clinical.savel.ai', share: 0 },
  { key: 'admin-ek', name: 'Jonas Ek', short: 'J. Ek', role: 'ADMIN', title: 'Platform administrator', email: 'jonas.ek@clinical.savel.ai', share: 0 },
] as const;

export type CareTeamKey = (typeof CARE_TEAM)[number]['key'];
