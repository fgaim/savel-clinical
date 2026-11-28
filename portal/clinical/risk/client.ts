/**
 * Experimental Synthetic Risk Model Pipeline (Section 4.5).
 * Labelled everywhere: "Experimental — trained on synthetic data — not clinically valid."
 *
 * Extracts structured features strictly from PatientTimelineSnapshot (so real registry
 * data can replace synthetic data later without rework). Calls `clinical-py` when available,
 * and includes a clean in-process regularized logistic regression fallback for tests/offline.
 */
import { config } from '@/lib/config';
import type { PatientTimelineSnapshot } from '@/clinical/types';

export const RISK_MODEL_DISCLAIMER = 'Experimental — trained on synthetic data — not clinically valid.';

export interface PatientRiskFeatures {
  patient_id: string;
  age: number;
  disease_duration_years: number;
  seropositive: number;
  remission_months: number;
  das28_last: number;
  das28_mean_12m: number;
  crp_last: number;
  prior_flares: number;
  on_biologic: number;
  on_jak: number;
  on_glucocorticoid: number;
  comorbidity_count: number;
  label_flare_12m: number | null;
}

export interface RiskPredictionOutput {
  patientId: string;
  flareRisk12m: number;
  riskBand: 'low' | 'moderate' | 'high';
  topContributors: { feature: string; value: number; contribution: number }[];
  modelVersion: string;
  disclaimer: string;
}

export interface RiskTrainMetrics {
  modelVersion: string;
  trainN: number;
  testN: number;
  positiveRate: number;
  auroc: number;
  brierScore: number;
  calibration: { bin: string; count: number; mean_predicted: number; observed_rate: number }[];
  disclaimer: string;
}

const FEATURE_KEYS = [
  'age',
  'disease_duration_years',
  'seropositive',
  'remission_months',
  'das28_last',
  'das28_mean_12m',
  'crp_last',
  'prior_flares',
  'on_biologic',
  'on_jak',
  'on_glucocorticoid',
  'comorbidity_count',
] as const;

export function extractRiskFeatures(
  patient: PatientTimelineSnapshot,
  refDate = new Date('2026-11-28T00:00:00Z'),
): PatientRiskFeatures {
  const age = Math.max(18, (refDate.getTime() - new Date(patient.birthDate).getTime()) / (365.25 * 86_400_000));
  const duration = Math.max(0.5, (refDate.getTime() - new Date(patient.diagnosisDate).getTime()) / (365.25 * 86_400_000));

  const dasObs = patient.observations
    .filter((o) => o.code === 'DAS28-CRP' && o.valueNum !== null)
    .sort((a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime());
  const crpObs = patient.observations
    .filter((o) => o.code === 'CRP' && o.valueNum !== null)
    .sort((a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime());

  const last12m = dasObs.filter((o) => refDate.getTime() - new Date(o.observedAt).getTime() <= 365 * 86_400_000);
  const dasLast = dasObs.at(-1)?.valueNum ?? 2.6;
  const dasMean12m = last12m.length
    ? last12m.reduce((s, o) => s + o.valueNum!, 0) / last12m.length
    : dasLast;
  const crpLast = crpObs.at(-1)?.valueNum ?? 5.0;

  let remMonths = 0;
  const trailingRem = [];
  for (let i = dasObs.length - 1; i >= 0; i--) {
    if (dasObs[i]!.valueNum! < 2.6) trailingRem.unshift(dasObs[i]!);
    else break;
  }
  if (trailingRem.length >= 2) {
    remMonths = (new Date(trailingRem.at(-1)!.observedAt).getTime() - new Date(trailingRem[0]!.observedAt).getTime()) / (30 * 86_400_000);
  }

  let priorFlares = 0;
  for (let i = 1; i < dasObs.length; i++) {
    if (dasObs[i]!.valueNum! - dasObs[i - 1]!.valueNum! >= 0.6 && dasObs[i]!.valueNum! >= 2.6) priorFlares++;
  }

  const activeMeds = patient.medications.filter((m) => m.status !== 'stopped');
  return {
    patient_id: patient.id,
    age: Math.round(age * 10) / 10,
    disease_duration_years: Math.round(duration * 10) / 10,
    seropositive: patient.rfPositive || patient.acpaPositive ? 1 : 0,
    remission_months: Math.round(remMonths * 10) / 10,
    das28_last: Math.round(dasLast * 100) / 100,
    das28_mean_12m: Math.round(dasMean12m * 100) / 100,
    crp_last: Math.round(crpLast * 10) / 10,
    prior_flares: priorFlares,
    on_biologic: activeMeds.some((m) => m.drugClass === 'bDMARD') ? 1 : 0,
    on_jak: activeMeds.some((m) => m.drugClass === 'tsDMARD') ? 1 : 0,
    on_glucocorticoid: activeMeds.some((m) => m.drugClass === 'glucocorticoid') ? 1 : 0,
    comorbidity_count: patient.comorbidities.length,
    label_flare_12m: patient.groundTruth?.flareWithin12mAfterTaper ?? null,
  };
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
}

function computeAuroc(labels: number[], scores: number[]): number {
  let pos = 0;
  let neg = 0;
  let concordant = 0;
  let ties = 0;
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] === 1) pos++;
    else neg++;
  }
  if (pos === 0 || neg === 0) return 0.5;
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] !== 1) continue;
    for (let j = 0; j < labels.length; j++) {
      if (labels[j] !== 0) continue;
      if (scores[i]! > scores[j]!) concordant++;
      else if (scores[i]! === scores[j]!) ties++;
    }
  }
  return Math.round(((concordant + 0.5 * ties) / (pos * neg)) * 10000) / 10000;
}

/** Pure TypeScript fallback trainer/predictor (L2-regularized logistic regression). */
export function trainAndPredictLocal(rows: PatientRiskFeatures[]): {
  metrics: RiskTrainMetrics;
  predictions: RiskPredictionOutput[];
} {
  const labeled = rows.filter((r) => r.label_flare_12m !== null);
  const split = Math.max(5, Math.floor(labeled.length * 0.75));
  const train = labeled.slice(0, split);
  const test = labeled.slice(split);

  // Standardize features
  const means = FEATURE_KEYS.map((k) => train.reduce((s, r) => s + r[k], 0) / Math.max(1, train.length));
  const stds = FEATURE_KEYS.map((k, idx) => {
    const v = train.reduce((s, r) => s + (r[k] - means[idx]!) ** 2, 0) / Math.max(1, train.length);
    return Math.sqrt(v) || 1;
  });

  const standardize = (r: PatientRiskFeatures) => FEATURE_KEYS.map((k, idx) => (r[k] - means[idx]!) / stds[idx]!);

  const weights = new Array<number>(FEATURE_KEYS.length).fill(0);
  let bias = 0;
  const lr = 0.08;
  const lambda = 0.2;

  for (let epoch = 0; epoch < 150; epoch++) {
    const gradW = new Array<number>(FEATURE_KEYS.length).fill(0);
    let gradB = 0;
    for (const r of train) {
      const x = standardize(r);
      const z = x.reduce((s, v, i) => s + v * weights[i]!, bias);
      const err = sigmoid(z) - (r.label_flare_12m ?? 0);
      gradB += err;
      for (let i = 0; i < x.length; i++) gradW[i]! += err * x[i]!;
    }
    const n = Math.max(1, train.length);
    bias -= (lr * gradB) / n;
    for (let i = 0; i < weights.length; i++) {
      weights[i]! -= lr * (gradW[i]! / n + lambda * weights[i]!);
    }
  }

  const testScores = test.map((r) => {
    const x = standardize(r);
    return sigmoid(x.reduce((s, v, i) => s + v * weights[i]!, bias));
  });
  const testLabels = test.map((r) => r.label_flare_12m ?? 0);
  const auroc = computeAuroc(testLabels, testScores);
  const brierScore =
    test.length > 0
      ? Math.round((testScores.reduce((s, p, i) => s + (p - testLabels[i]!) ** 2, 0) / test.length) * 10000) / 10000
      : 0;

  const calibration = [0, 0.2, 0.4, 0.6, 0.8].map((lo, bi) => {
    const hi = lo + 0.2;
    const idxs = testScores
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p >= lo && (bi === 4 ? p <= hi : p < hi));
    return {
      bin: `${lo.toFixed(1)}-${hi.toFixed(1)}`,
      count: idxs.length,
      mean_predicted: idxs.length ? Math.round((idxs.reduce((s, x) => s + x.p, 0) / idxs.length) * 1000) / 1000 : 0,
      observed_rate: idxs.length ? Math.round((idxs.reduce((s, x) => s + testLabels[x.i]!, 0) / idxs.length) * 1000) / 1000 : 0,
    };
  }).filter((b) => b.count > 0);

  const modelVersion = 'synth-logreg-ts-v1.0.0';
  const predictions: RiskPredictionOutput[] = rows.map((r) => {
    const x = standardize(r);
    const prob = Math.round(sigmoid(x.reduce((s, v, i) => s + v * weights[i]!, bias)) * 10000) / 10000;
    const contribs = FEATURE_KEYS.map((k, i) => ({
      feature: k,
      value: r[k],
      contribution: Math.round(x[i]! * weights[i]! * 10000) / 10000,
    })).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
    return {
      patientId: r.patient_id,
      flareRisk12m: prob,
      riskBand: prob >= 0.45 ? 'high' : prob >= 0.2 ? 'moderate' : 'low',
      topContributors: contribs.slice(0, 5),
      modelVersion,
      disclaimer: RISK_MODEL_DISCLAIMER,
    };
  });

  return {
    metrics: {
      modelVersion,
      trainN: train.length,
      testN: test.length,
      positiveRate: test.length ? Math.round((testLabels.reduce((s, y) => s + y, 0) / test.length) * 1000) / 1000 : 0,
      auroc,
      brierScore,
      calibration,
      disclaimer: RISK_MODEL_DISCLAIMER,
    },
    predictions,
  };
}

/** Tries `clinical-py` sidecar first, falling back seamlessly to the local TS trainer. */
export async function runRiskPipeline(patients: PatientTimelineSnapshot[]) {
  const rows = patients.map((p) => extractRiskFeatures(p));
  try {
    const trainRes = await fetch(`${config.pyUrl()}/risk/train`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows }),
      signal: AbortSignal.timeout(10_000),
    });
    if (trainRes.ok) {
      const trained = (await trainRes.json()) as {
        ok?: boolean;
        model_version: string;
        train_n: number;
        test_n: number;
        positive_rate: number;
        auroc: number;
        brier_score: number;
        calibration: RiskTrainMetrics['calibration'];
        disclaimer: string;
      };
      if (trained.ok) {
        const predRes = await fetch(`${config.pyUrl()}/risk/predict`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows }),
          signal: AbortSignal.timeout(10_000),
        });
        if (predRes.ok) {
          const pred = (await predRes.json()) as {
            ok?: boolean;
            predictions: {
              patient_id: string;
              flare_risk_12m: number;
              risk_band: 'low' | 'moderate' | 'high';
              top_contributors: { feature: string; value: number; contribution: number }[];
              model_version: string;
              disclaimer: string;
            }[];
          };
          if (pred.ok) {
            return {
              metrics: {
                modelVersion: trained.model_version,
                trainN: trained.train_n,
                testN: trained.test_n,
                positiveRate: trained.positive_rate,
                auroc: trained.auroc,
                brierScore: trained.brier_score,
                calibration: trained.calibration,
                disclaimer: trained.disclaimer,
              },
              predictions: pred.predictions.map((x) => ({
                patientId: x.patient_id,
                flareRisk12m: x.flare_risk_12m,
                riskBand: x.risk_band,
                topContributors: x.top_contributors,
                modelVersion: x.model_version,
                disclaimer: x.disclaimer,
              })),
            };
          }
        }
      }
    }
  } catch {
    // Sidecar unreachable (e.g. unit test or local dev without Python container)
  }
  return trainAndPredictLocal(rows);
}
