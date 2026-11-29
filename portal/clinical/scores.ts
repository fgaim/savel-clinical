/**
 * Composite disease-activity indices from their components. Shared by the simulator, Portal-entered
 * assessments and the assessment form's live preview, so a score is computed one way everywhere.
 */
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** DAS28-CRP (Wells 2009 / EULAR) from its components (CRP in mg/L, patient global 0–100 mm). */
export function computeDas28Crp(tjc28: number, sjc28: number, crpMgL: number, pgaMm: number): number {
  return round(0.56 * Math.sqrt(Math.max(0, tjc28)) + 0.28 * Math.sqrt(Math.max(0, sjc28)) + 0.36 * Math.log(Math.max(0, crpMgL) + 1) + 0.014 * clamp(pgaMm, 0, 100) + 0.96, 2);
}

/** CDAI (Aletaha 2005) from its components (patient and evaluator globals in mm, converted to 0–10). */
export function computeCdai(tjc28: number, sjc28: number, pgaMm: number, egaMm: number): number {
  return round(tjc28 + sjc28 + pgaMm / 10 + egaMm / 10, 1);
}
