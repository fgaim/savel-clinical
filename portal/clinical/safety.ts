/**
 * Safety and prevention data (rules R9–R12): pre-treatment screening, vaccinations, reproductive
 * status and drug levels. Pure constants shared by the simulator, the rules engine, the patient
 * page and the entry form. FHIR mapping: screening results, reproductive status and drug levels
 * are Observations; vaccinations are Immunizations (stored here as Observations of category
 * 'immunization' until an Immunization table is needed).
 */

/** Screening before advanced therapy (category 'screening'); valueText is a SCREEN_RESULTS key. */
export const SCREENING: Record<string, string> = {
  IGRA: 'TB screen (IGRA)',
  HBSAG: 'Hepatitis B surface antigen (HBsAg)',
  'ANTI-HBC': 'Hepatitis B core antibody (anti-HBc)',
  'ANTI-HCV': 'Hepatitis C antibody (anti-HCV)',
};
export const SCREEN_RESULTS: Record<string, string> = { negative: 'Negative', positive: 'Positive', indeterminate: 'Indeterminate' };

/** Vaccinations (category 'immunization'); valueText 'given'. */
export const VACCINES: Record<string, string> = {
  'VACC-PNEUMO': 'Pneumococcal vaccination',
  'VACC-ZOSTER': 'Recombinant zoster vaccination',
};

/** Reproductive status (category 'reproductive', code REPRO_STATUS); valueText is a key here. */
export const REPRO_STATUS = 'REPRO-STATUS';
export const REPRO: Record<string, string> = {
  planning_pregnancy: 'Planning pregnancy',
  pregnant: 'Pregnant',
  not_planning: 'Not planning pregnancy',
};

/** Leflunomide's active metabolite (teriflunomide, A771726), mg/L (category 'drug_level'). */
export const TERIFLUNOMIDE = 'TERIFLUNOMIDE';

/** Label for any safety or prevention code (screening, vaccines, status, levels). */
export const SAFETY_LABEL: Record<string, string> = { ...SCREENING, ...VACCINES, [REPRO_STATUS]: 'Reproductive status', [TERIFLUNOMIDE]: 'Teriflunomide level' };

/** A stored value in words ("negative", "planning_pregnancy" → "Planning pregnancy"). */
export function safetyValue(code: string, valueText: string | null | undefined, valueNum?: number | null): string {
  if (code === REPRO_STATUS) return REPRO[valueText ?? ''] ?? valueText ?? '—';
  if (code in SCREENING) return SCREEN_RESULTS[valueText ?? ''] ?? valueText ?? '—';
  if (code in VACCINES) return valueText === 'given' ? 'Given' : valueText ?? '—';
  return valueNum != null ? String(valueNum) : valueText ?? '—';
}

/** JAK inhibitors (EMA 2023 Article 20 referral) among the drugs we model. */
export const JAK_INHIBITORS = ['tofacitinib', 'baricitinib', 'upadacitinib'];
