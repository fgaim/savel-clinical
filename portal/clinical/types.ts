/**
 * Canonical FHIR-aligned clinical data types (Section 4.1–4.5).
 * Pure types with zero platform/DB coupling so rules, synthetic generator,
 * extraction, summary, and evaluation share one strict contract.
 */

export type DrugClass = 'csDMARD' | 'glucocorticoid' | 'bDMARD' | 'tsDMARD';
export type FlagSeverity = 'INFO' | 'AMBER' | 'RED';
export type DiseaseActivityCategory = 'remission' | 'low' | 'moderate' | 'high' | 'unknown';

export interface TimelineEncounter {
  id: string;
  occurredAt: string; // ISO timestamp
  encounterType: string;
  clinicianName: string;
  location: string;
  summary?: string;
}

export interface TimelineObservation {
  id: string;
  encounterId?: string | null;
  observedAt: string;
  category: 'disease_activity' | 'pro' | 'safety_lab';
  code: string;
  valueNum: number | null;
  valueText?: string | null;
  unit?: string | null;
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
  language: 'en' | 'sv';
  rawText: string;
}

export interface GroundTruthFlag {
  ruleId: string;
  onsetDate: string;
  reason: string;
}

export interface GroundTruthNoteFact {
  noteId: string;
  factType: 'medication_change' | 'joint_count' | 'symptom' | 'adverse_event' | 'plan';
  field: string;
  value: string;
  isConflict: boolean;
}

export interface PatientGroundTruth {
  scenarioTag: string;
  expectedFlags: GroundTruthFlag[];
  expectedNoteFacts: GroundTruthNoteFact[];
  taperedCohort: boolean;
  flareWithin12mAfterTaper: number | null; // 0 | 1 | null (synthetic ML target only)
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
  comorbidities: string[];
  scenarioTag: string;
  encounters: TimelineEncounter[];
  observations: TimelineObservation[];
  medications: TimelineMedication[];
  notes: TimelineNote[];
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
}

export interface ExtractedFactCandidate {
  noteId: string;
  factType: 'medication_change' | 'joint_count' | 'symptom' | 'adverse_event' | 'plan';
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
