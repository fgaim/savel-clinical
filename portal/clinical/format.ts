/** Display helpers for clinical values (pure; no data access). */
export const DAY = 86_400_000;

export function ageOn(birth: Date | string, at = new Date()): number {
  return Math.floor((at.getTime() - new Date(birth).getTime()) / (365.25 * DAY));
}

/** Disease-activity category from DAS28-CRP (published cut-offs; the rule set's R1 holds the configured ones). */
export function dasCategory(v: number | null | undefined, t = { remission_lt: 2.6, low_lte: 3.2, moderate_lte: 5.1 }): 'remission' | 'low' | 'moderate' | 'high' | null {
  if (v == null) return null;
  return v < t.remission_lt ? 'remission' : v <= t.low_lte ? 'low' : v <= t.moderate_lte ? 'moderate' : 'high';
}

export function cdaiCategory(v: number | null | undefined): 'remission' | 'low' | 'moderate' | 'high' | null {
  if (v == null) return null;
  return v <= 2.8 ? 'remission' : v <= 10 ? 'low' : v <= 22 ? 'moderate' : 'high';
}

export const DRUG_LABEL: Record<string, string> = {
  methotrexate: 'Methotrexate', leflunomide: 'Leflunomide', sulfasalazine: 'Sulfasalazine', hydroxychloroquine: 'Hydroxychloroquine', adalimumab: 'Adalimumab', etanercept: 'Etanercept',
  certolizumab: 'Certolizumab pegol', tocilizumab: 'Tocilizumab', abatacept: 'Abatacept', rituximab: 'Rituximab', tofacitinib: 'Tofacitinib', baricitinib: 'Baricitinib', upadacitinib: 'Upadacitinib', prednisolone: 'Prednisolone',
};
export const drugLabel = (d: string) => DRUG_LABEL[d] ?? d.charAt(0).toUpperCase() + d.slice(1);
export const regimen = (m: { drugName: string; dose: number; doseUnit: string; frequency: string }) => `${drugLabel(m.drugName)} ${m.dose} ${m.doseUnit} ${m.frequency}`;

export const RULE_SHORT: Record<string, string> = {
  R1: 'Disease activity', R2: 'No 3-month improvement', R3: 'Target not reached', R4: 'Tapering review', R5: 'Glucocorticoid exposure', R6: 'Safety labs overdue', R7: 'Flare after taper', R8: 'Missing follow-up',
  R9: 'Screening not documented', R10: 'Pregnancy and teratogen', R11: 'Vaccinations', R12: 'JAK inhibitor risk',
};

export const LAB_LABEL: Record<string, string> = { HB: 'Haemoglobin', CBC: 'White cells', PLT: 'Platelets', ALT: 'ALT', CREATININE: 'Creatinine' };

export function daysAgo(d: Date | string | null | undefined): number | null {
  return d ? Math.round((Date.now() - new Date(d).getTime()) / DAY) : null;
}

export function trend(cur: number | null | undefined, prev: number | null | undefined, eps = 0.3): 'up' | 'down' | 'flat' | null {
  if (cur == null || prev == null) return null;
  return cur > prev + eps ? 'up' : cur < prev - eps ? 'down' : 'flat';
}
