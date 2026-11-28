/**
 * Experimental risk model (spec §4.5): flare within 12 months after tapering advanced therapy.
 * Trained on synthetic data only, so it can learn only what the simulator encodes: the point is the
 * pipeline (features as of a date, out-of-fold evaluation, calibration, per-feature attributions),
 * built so registry data could replace synthetic data later without rework.
 *
 *   training rows: one per dose reduction in the cohort, features as of the taper date, label from
 *                  the simulation's latent outcome (flare within 12 months, ground truth);
 *   predictions:   patients on full-dose advanced therapy in remission (tapering candidates) and
 *                  patients on a reduced dose, features as of today: "if tapered now".
 * Always labelled "Experimental — trained on synthetic data — not clinically valid."
 */
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { audit } from '@/lib/audit';
import type { Prisma } from '@/generated/prisma/client';
import { snapshotBatches } from '@/clinical/data/snapshot';
import { simulateCohort } from '@/clinical/synthetic/simulator';
import type { PatientTimelineSnapshot } from '@/clinical/types';

export const RISK_DISCLAIMER = 'Experimental — trained on synthetic data — not clinically valid.';
export const FEATURES = ['age', 'disease_years', 'seropositive', 'smoker', 'comorbidities', 'remission_months', 'das28_last', 'das28_mean_12m', 'das28_sd_12m', 'crp_last', 'haq_last', 'prior_flares', 'prior_advanced', 'on_jak', 'on_gc', 'on_mtx'] as const;
export type Features = Record<(typeof FEATURES)[number], number>;

const DAY = 86_400_000;

/** Features as of a date, from what was recorded by then (no look-ahead). */
export function featuresAt(p: PatientTimelineSnapshot, at: Date): Features {
  const t = at.getTime();
  const das = p.observations.filter((o) => o.code === 'DAS28-CRP' && new Date(o.observedAt).getTime() <= t).map((o) => ({ v: o.valueNum!, t: new Date(o.observedAt).getTime() }));
  const last12 = das.filter((d) => d.t >= t - 365 * DAY).map((d) => d.v);
  const mean = last12.length ? last12.reduce((a, b) => a + b, 0) / last12.length : das.at(-1)?.v ?? 3;
  const sd = last12.length > 1 ? Math.sqrt(last12.reduce((a, b) => a + (b - mean) ** 2, 0) / (last12.length - 1)) : 0;
  let remStart: number | null = null;
  for (let i = das.length - 1; i >= 0 && das[i]!.v < 2.6; i--) remStart = das[i]!.t;
  let flares = 0;
  for (let i = 1; i < das.length; i++) if (das[i]!.v - das[i - 1]!.v >= 1.2) flares++;
  const last = (code: string) => [...p.observations].reverse().find((o) => o.code === code && new Date(o.observedAt).getTime() <= t)?.valueNum ?? 0;
  const running = p.medications.filter((m) => new Date(m.startDate).getTime() <= t && (!m.endDate || new Date(m.endDate).getTime() > t));
  const advancedEver = new Set(p.medications.filter((m) => (m.drugClass === 'bDMARD' || m.drugClass === 'tsDMARD') && new Date(m.startDate).getTime() <= t).map((m) => m.drugName));
  return {
    age: (t - new Date(p.birthDate).getTime()) / (365.25 * DAY),
    disease_years: (t - new Date(p.diagnosisDate).getTime()) / (365.25 * DAY),
    seropositive: p.rfPositive || p.acpaPositive ? 1 : 0,
    smoker: p.smoker ? 1 : 0,
    comorbidities: p.comorbidities.length,
    remission_months: remStart ? (t - remStart) / (30 * DAY) : 0,
    das28_last: das.at(-1)?.v ?? 3,
    das28_mean_12m: mean,
    das28_sd_12m: sd,
    crp_last: last('CRP'),
    haq_last: last('HAQ-DI'),
    prior_flares: flares,
    prior_advanced: advancedEver.size,
    on_jak: running.some((m) => ['tofacitinib', 'baricitinib', 'upadacitinib'].includes(m.drugName)) ? 1 : 0,
    on_gc: running.some((m) => m.drugClass === 'glucocorticoid') ? 1 : 0,
    on_mtx: running.some((m) => m.drugName === 'methotrexate') ? 1 : 0,
  };
}

type TrainResult = { ok: boolean; error?: string; model_version?: string; metrics?: Record<string, unknown>; importance?: { feature: string; importance: number; sd: number }[] };

async function py<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${config.pyUrl()}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`clinical-py ${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

const tapersOf = (p: PatientTimelineSnapshot) => (p.groundTruth?.tapers ?? []).filter((t) => t.flareWithin12m !== null).map((t) => ({ patient_id: p.id, features: featuresAt({ ...p, groundTruth: undefined }, new Date(t.date)), label: t.flareWithin12m as number }));

/**
 * Development and validation, as a registry model would be built: train (with 5-fold
 * cross-validation) on a separate synthetic development cohort of 8,000 patients, then validate on
 * the clinic cohort's own tapers, which the model never saw. Then score today's candidates.
 */
export async function runRiskPipeline(): Promise<TrainResult & { predicted: number; external?: { n: number; auroc: number | null } }> {
  const now = new Date();
  const dev = simulateCohort({ size: 8000, seed: 777_001, referenceDate: now });
  const train = dev.flatMap(tapersOf).map((r) => ({ ...r, patient_id: `DEV-${r.patient_id}` }));
  const validate: { patient_id: string; features: Features; label: number }[] = [];
  const score: { patient_id: string; features: Features }[] = [];
  for await (const batch of snapshotBatches({ groundTruth: true })) {
    for (const p of batch) {
      validate.push(...tapersOf(p));
      const running = p.medications.filter((m) => !m.endDate && (m.drugClass === 'bDMARD' || m.drugClass === 'tsDMARD'));
      if (!running.length) continue;
      const f = featuresAt({ ...p, groundTruth: undefined }, now);
      if (running.some((m) => !m.isFullDose) || f.remission_months >= 3) score.push({ patient_id: p.id, features: f });
    }
  }
  const t = await py<TrainResult>('/risk/train', { rows: train, feature_names: FEATURES, seed: 42, folds: 5 });
  if (!t.ok) return { ...t, predicted: 0 };
  // An empty clinic cohort (e.g. mid-regeneration) has nothing to score or validate on.
  type Predicted = { ok: boolean; model_version: string; predictions: { patient_id: string; risk: number; band: string; contributors: unknown[] }[] };
  const pr: Predicted = score.length ? await py<Predicted>('/risk/predict', { rows: score }) : { ok: true, model_version: t.model_version ?? '', predictions: [] };
  // External validation on the clinic cohort's tapers (rank AUROC computed here, no library).
  const ext = validate.length ? await py<{ predictions: { risk: number }[] }>('/risk/predict', { rows: validate }) : { predictions: [] };
  const pairs = validate.map((v, i) => ({ y: v.label, p: ext.predictions[i]?.risk ?? 0 }));
  const pos = pairs.filter((x) => x.y === 1), neg = pairs.filter((x) => x.y === 0);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a.p > b.p ? 1 : a.p === b.p ? 0.5 : 0;
  const external = { n: pairs.length, auroc: pos.length && neg.length ? Math.round((wins / (pos.length * neg.length)) * 1000) / 1000 : null };
  if (t.metrics) Object.assign(t.metrics, { external, development_cohort: { patients: dev.length, seed: 777_001 } });
  await prisma.riskPrediction.deleteMany({});
  await prisma.riskPrediction.createMany({ data: pr.predictions.map((x) => ({ patientId: x.patient_id, modelVersion: pr.model_version, flareRisk12m: x.risk, riskBand: x.band, topContributors: x.contributors as Prisma.InputJsonValue, disclaimer: RISK_DISCLAIMER })) });
  await prisma.setting.upsert({ where: { key: 'risk.model' }, create: { key: 'risk.model', value: { version: t.model_version, metrics: t.metrics, importance: t.importance, trainedAt: now.toISOString(), features: [...FEATURES] } as unknown as Prisma.InputJsonValue }, update: { value: { version: t.model_version, metrics: t.metrics, importance: t.importance, trainedAt: now.toISOString(), features: [...FEATURES] } as unknown as Prisma.InputJsonValue } });
  await audit(null, 'risk.train', 'model:flare-after-taper', { version: t.model_version, n: train.length, predicted: pr.predictions.length });
  return { ...t, predicted: pr.predictions.length, external };
}
