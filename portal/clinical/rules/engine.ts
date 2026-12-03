/**
 * Deterministic, Explainable Clinical Rules Engine (Section 4.4).
 *
 * Principle 1: NO LLM IN THE DECISION PATH.
 * Inputs come strictly from the patient's structured timeline and versioned YAML config.
 * Every produced flag links to triggering event IDs, computed values, rule version, and citation.
 */
import { loadDrugMonitoring, loadRuleset, type DrugMonitoringConfig, type RuleDef, type RulesetConfig } from '@/clinical/config-loader';
import type {
  DiseaseActivityCategory,
  EvaluatedFlag,
  PatientTimelineSnapshot,
  TimelineMedication,
  TimelineObservation,
} from '@/clinical/types';
import { REPRO, REPRO_STATUS, SCREENING, VACCINES } from '@/clinical/safety';

const MS_PER_DAY = 86_400_000;

function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
}

function interpolate(template: string, vars: Record<string, string | number>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{{${k}}}`, String(v));
  }
  return out;
}

export function classifyDas28Crp(value: number, rule: RuleDef): DiseaseActivityCategory {
  const t = (rule.thresholds?.das28_crp ?? { remission_lt: 2.6, low_lte: 3.2, moderate_lte: 5.1 }) as {
    remission_lt: number;
    low_lte: number;
    moderate_lte: number;
  };
  if (value < t.remission_lt) return 'remission';
  if (value <= t.low_lte) return 'low';
  if (value <= t.moderate_lte) return 'moderate';
  return 'high';
}

export function classifyCdai(value: number, rule: RuleDef): DiseaseActivityCategory {
  const t = (rule.thresholds?.cdai ?? { remission_lte: 2.8, low_lte: 10.0, moderate_lte: 22.0 }) as {
    remission_lte: number;
    low_lte: number;
    moderate_lte: number;
  };
  if (value <= t.remission_lte) return 'remission';
  if (value <= t.low_lte) return 'low';
  if (value <= t.moderate_lte) return 'moderate';
  return 'high';
}

function sortedByCode(observations: TimelineObservation[], code: string): TimelineObservation[] {
  return observations
    .filter((o) => o.code === code && o.valueNum !== null)
    .sort((a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime());
}

function activeMeds(medications: TimelineMedication[], refDate: Date): TimelineMedication[] {
  return medications.filter((m) => {
    if (m.status === 'stopped') return false;
    if (m.endDate && new Date(m.endDate) <= refDate) return false;
    return new Date(m.startDate) <= refDate;
  });
}

function makeFlag(
  rule: RuleDef,
  title: string,
  promptForReview: string,
  triggeringEventIds: string[],
  computedValues: Record<string, string | number | boolean | null>,
  onsetAt?: Date | null,
  /** A more specific source than the rule's (e.g. the drug's own product information). */
  citationKey?: string,
): EvaluatedFlag {
  return {
    onsetAt: onsetAt ? onsetAt.toISOString() : null,
    ruleId: rule.id,
    ruleVersion: rule.version,
    ruleName: rule.name,
    ruleValidationStatus: rule.validation_status,
    severity: rule.severity,
    title,
    promptForReview,
    citationKey: citationKey ?? rule.citation_key,
    citationText: rule.citation_text,
    triggeringEventIds,
    computedValues,
  };
}

export function evaluatePatientRules(
  patient: PatientTimelineSnapshot,
  referenceDate = new Date(),
  ruleset?: RulesetConfig,
  drugMonitoring?: DrugMonitoringConfig,
): EvaluatedFlag[] {
  const rs = ruleset ?? loadRuleset();
  const dm = drugMonitoring ?? loadDrugMonitoring();
  // Only what was known at the reference date (backtests evaluate at past dates).
  const refMs = referenceDate.getTime();
  patient = {
    ...patient,
    observations: patient.observations.filter((o) => new Date(o.observedAt).getTime() <= refMs),
    medications: patient.medications
      .filter((m) => new Date(m.startDate).getTime() <= refMs)
      // A regimen that ended after the reference date was still running then (a later stop does not apply yet).
      .map((m) => (m.endDate && new Date(m.endDate).getTime() > refMs ? { ...m, endDate: null, status: m.status === 'stopped' ? (m.isFullDose ? 'active' as const : 'tapered' as const) : m.status } : m))
      .map((m) => (m.taperingReviewAt && new Date(m.taperingReviewAt).getTime() > refMs ? { ...m, taperingReviewAt: null } : m)),
  };
  const byId = new Map(rs.rules.map((r) => [r.id, r]));
  const flags: EvaluatedFlag[] = [];

  const dasList = sortedByCode(patient.observations, 'DAS28-CRP');
  const cdaiList = sortedByCode(patient.observations, 'CDAI');
  const latestDas = dasList.at(-1) ?? null;
  const latestCdai = cdaiList.at(-1) ?? null;
  const currentMeds = activeMeds(patient.medications, referenceDate);

  // R1: Disease activity category (INFO)
  const r1 = byId.get('R1');
  if (r1 && (latestDas || latestCdai)) {
    const useDas = Boolean(latestDas);
    const obs = (useDas ? latestDas : latestCdai)!;
    const category = useDas ? classifyDas28Crp(obs.valueNum!, r1) : classifyCdai(obs.valueNum!, r1);
    flags.push(
      makeFlag(
        r1,
        `Disease activity: ${category}`,
        interpolate(r1.prompt_template, { category, metric: obs.code, value: obs.valueNum! }),
        [obs.id],
        { category, metric: obs.code, value: obs.valueNum!, observedAt: obs.observedAt },
        new Date(obs.observedAt),
      ),
    );
  }

  // Latest DMARD start/change for R2 & R3
  const dmards = currentMeds
    .filter((m) => m.drugClass === 'csDMARD' || m.drugClass === 'bDMARD' || m.drugClass === 'tsDMARD')
    .sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
  const latestDmard = dmards[0] ?? null;

  // R2: Treat-to-target, no improvement within ~3 months.
  // v1.0: a follow-up DAS28-CRP still above target and less than min_das28_drop below the baseline
  // at the change. v1.1 (windows.unassessed_after_days set) adds a second basis: active disease at
  // the change and no follow-up assessment since, by that many days (response not yet assessed).
  const r2 = byId.get('R2');
  if (r2 && latestDmard && latestDas) {
    const daysSinceChange = daysBetween(new Date(latestDmard.startDate), referenceDate);
    const minDays = r2.windows?.min_days_since_change ?? 75;
    const maxDays = r2.windows?.max_days_since_change ?? 180;
    const lookback = r2.windows?.baseline_lookback_days ?? 45;
    const unassessedAfter = r2.windows?.unassessed_after_days;
    const minDrop = Number(r2.thresholds?.min_das28_drop ?? 0.6);
    const activeGt = Number(r2.thresholds?.active_das28_gt ?? 3.2);
    const startMs = new Date(latestDmard.startDate).getTime();
    const atChange = (o: TimelineObservation) => {
      const diff = (new Date(o.observedAt).getTime() - startMs) / MS_PER_DAY;
      return diff >= -lookback && diff <= 30;
    };
    const baseline = dasList.find((o) => atChange(o) && o.id !== latestDas.id);
    const v11 = unassessedAfter !== undefined;
    // v1.1: the follow-up must be a visit after the change window, not a second baseline reading.
    const followedUp = !atChange(latestDas) && new Date(latestDas.observedAt).getTime() > startMs;
    const common = { drug: latestDmard.drugName, daysSinceChange };

    if (daysSinceChange >= minDays && daysSinceChange < maxDays && (followedUp || !v11) && latestDas.valueNum! > activeGt && baseline && baseline.valueNum! - latestDas.valueNum! < minDrop) {
      const drop = Math.round((baseline.valueNum! - latestDas.valueNum!) * 100) / 100;
      flags.push(
        makeFlag(
          r2,
          'Review treatment (no 3-month improvement)',
          interpolate(r2.prompt_template, { drug: latestDmard.drugName, baseline: baseline.valueNum!, current: latestDas.valueNum! }),
          [latestDmard.id, baseline.id, latestDas.id],
          { ...common, ...(v11 ? { basis: 'measured' } : {}), baselineDas28: baseline.valueNum!, currentDas28: latestDas.valueNum!, das28Drop: drop },
          // v1.1: onset when the data showed it (the follow-up visit), not before it existed.
          new Date(v11 ? Math.max(startMs + minDays * MS_PER_DAY, new Date(latestDas.observedAt).getTime()) : startMs + minDays * MS_PER_DAY),
        ),
      );
    } else if (unassessedAfter !== undefined && daysSinceChange >= unassessedAfter && daysSinceChange < maxDays && !followedUp && atChange(latestDas) && latestDas.valueNum! > activeGt) {
      flags.push(
        makeFlag(
          r2,
          'Response not yet assessed (3 months after change)',
          interpolate(r2.prompt_templates?.not_assessed ?? r2.prompt_template, { drug: latestDmard.drugName, baseline: latestDas.valueNum!, days: daysSinceChange }),
          [latestDmard.id, latestDas.id],
          { ...common, basis: 'not_assessed', baselineDas28: latestDas.valueNum! },
          new Date(startMs + unassessedAfter * MS_PER_DAY),
        ),
      );
    }
  }

  // R3: Treat-to-target, target not reached by 6 months.
  // v1.0: the latest DAS28-CRP above the low-activity cut-off.
  // v1.1 (thresholds.cdai_points_per_das28 set): the latest visit judged on DAS28-CRP and CDAI
  // together (distance from each low-activity cut-off, CDAI scaled to DAS28 points), so one noisy
  // index does not decide alone; a borderline visit counts when the previous visit (within
  // windows.confirm_lookback_days) was above target.
  const r3 = byId.get('R3');
  if (r3 && latestDmard && latestDas) {
    const daysSinceChange = daysBetween(new Date(latestDmard.startDate), referenceDate);
    const minDays = r3.windows?.min_days_since_change ?? 165;
    const targetLte = Number(r3.thresholds?.target_das28_lte ?? 3.2);
    const cdaiTarget = Number(r3.thresholds?.target_cdai_lte ?? 10);
    const cdaiScale = r3.thresholds?.cdai_points_per_das28 !== undefined ? Number(r3.thresholds.cdai_points_per_das28) : null;
    const combinedMargin = Number(r3.thresholds?.combined_margin ?? 0);
    const borderlineMargin = Number(r3.thresholds?.borderline_margin ?? 0);
    const lookback = r3.windows?.confirm_lookback_days ?? 200;
    if (daysSinceChange >= minDays) {
      const das = latestDas.valueNum!;
      const sameVisit = (o: TimelineObservation) => (latestDas.encounterId && o.encounterId === latestDas.encounterId) || Math.abs(daysBetween(new Date(o.observedAt), new Date(latestDas.observedAt))) <= 1;
      const cdai = cdaiScale !== null ? cdaiList.filter(sameVisit).at(-1) ?? null : null;
      const prev = dasList.length >= 2 ? dasList.at(-2)! : null;
      const prevAbove = !!prev && prev.valueNum! > targetLte && daysBetween(new Date(prev.observedAt), new Date(latestDas.observedAt)) <= lookback;
      let basis: 'das28' | 'combined' | 'confirmed_by_previous' | null = null;
      let score: number | null = null;
      if (cdaiScale === null) {
        if (das > targetLte) basis = 'das28';
      } else {
        score = Math.round(((das - targetLte) + (cdai ? (cdai.valueNum! - cdaiTarget) / cdaiScale : 0)) * 100) / 100;
        const margin = cdai ? combinedMargin : 0;
        if (score > margin) basis = cdai ? 'combined' : 'das28';
        else if (score > borderlineMargin && prevAbove) basis = 'confirmed_by_previous';
      }
      if (basis) {
        flags.push(
          makeFlag(
            r3,
            'Possible under-treatment — review target',
            interpolate(r3.prompt_template, { drug: latestDmard.drugName, current: das, cdai: cdai?.valueNum ?? '—' }),
            [latestDmard.id, latestDas.id, ...(cdai ? [cdai.id] : []), ...(basis === 'confirmed_by_previous' && prev ? [prev.id] : [])],
            {
              drug: latestDmard.drugName,
              daysSinceChange,
              currentDas28: das,
              targetDas28Lte: targetLte,
              ...(cdai ? { currentCdai: cdai.valueNum!, targetCdaiLte: cdaiTarget } : {}),
              ...(score !== null ? { combinedScore: score } : {}),
              ...(basis === 'confirmed_by_previous' && prev ? { previousDas28: prev.valueNum! } : {}),
              basis,
            },
            new Date(new Date(latestDmard.startDate).getTime() + minDays * MS_PER_DAY),
          ),
        );
      }
    }
  }

  // R4: Sustained remission on full-dose advanced therapy without tapering review
  const r4 = byId.get('R4');
  if (r4 && dasList.length >= 2) {
    const targetClasses = r4.target_drug_classes ?? ['bDMARD', 'tsDMARD'];
    const remThreshold = Number(r4.thresholds?.remission_das28_lt ?? 2.6);
    const minMonths = r4.windows?.min_remission_months ?? 6;
    const minVisits = r4.windows?.min_remission_visits ?? 2;
    const graceMonths = r4.windows?.tapering_review_grace_months ?? 12;
    // v1.1: a span in days, and up to `max_transient_readings` single low-activity readings
    // (below thresholds.transient_das28_lt) between remission readings, so one noisy visit does not
    // reset sustained remission. The latest reading must be in remission.
    const minSpanDays = r4.windows?.min_remission_days ?? minMonths * 28;
    const maxTransient = r4.windows?.max_transient_readings ?? 0;
    const transientLt = Number(r4.thresholds?.transient_das28_lt ?? remThreshold);

    const fullDoseAdv = currentMeds.find(
      (m) => targetClasses.includes(m.drugClass) && m.isFullDose && m.status === 'active',
    );
    if (fullDoseAdv) {
      const recentReview =
        fullDoseAdv.taperingReviewAt &&
        daysBetween(new Date(fullDoseAdv.taperingReviewAt), referenceDate) < graceMonths * 30;

      if (!recentReview) {
        // Trailing run of remission visits (with at most maxTransient transient readings inside it)
        const trailingRem: TimelineObservation[] = [];
        let transient = 0;
        for (let i = dasList.length - 1; i >= 0; i--) {
          const v = dasList[i]!.valueNum!;
          const inside = i !== dasList.length - 1 && i > 0 && dasList[i - 1]!.valueNum! < remThreshold;
          if (v < remThreshold) trailingRem.unshift(dasList[i]!);
          else if (v < transientLt && transient < maxTransient && inside) { transient++; trailingRem.unshift(dasList[i]!); }
          else break;
        }
        if (trailingRem.length >= minVisits) {
          const spanDays = daysBetween(new Date(trailingRem[0]!.observedAt), new Date(trailingRem.at(-1)!.observedAt));
          const spanMonths = Math.round((spanDays / 30) * 10) / 10;
          if (spanDays >= minSpanDays) {
            flags.push(
              makeFlag(
                r4,
                'Candidate for tapering review',
                interpolate(r4.prompt_template, { months: spanMonths, drug: fullDoseAdv.drugName }),
                [fullDoseAdv.id, ...trailingRem.map((o) => o.id)],
                {
                  drug: fullDoseAdv.drugName,
                  drugClass: fullDoseAdv.drugClass,
                  remissionMonths: spanMonths,
                  remissionVisits: trailingRem.length,
                  ...(maxTransient > 0 ? { transientReadings: transient } : {}),
                  latestDas28: trailingRem.at(-1)!.valueNum!,
                },
                new Date(new Date(trailingRem[0]!.observedAt).getTime() + minSpanDays * MS_PER_DAY),
              ),
            );
          }
        }
      }
    }
  }

  // R5: Prolonged glucocorticoid exposure
  const r5 = byId.get('R5');
  if (r5) {
    const maxDays = r5.windows?.max_duration_days ?? 90;
    const gc = currentMeds.find((m) => m.drugClass === 'glucocorticoid');
    if (gc) {
      const days = daysBetween(new Date(gc.startDate), referenceDate);
      if (days > maxDays) {
        flags.push(
          makeFlag(
            r5,
            'Review glucocorticoid taper',
            interpolate(r5.prompt_template, { drug: gc.drugName, dose: gc.dose, unit: gc.doseUnit, days }),
            [gc.id],
            { drug: gc.drugName, dose: gc.dose, unit: gc.doseUnit, durationDays: days, maxDays },
            new Date(new Date(gc.startDate).getTime() + maxDays * MS_PER_DAY),
          ),
        );
      }
    }
  }

  // R6: Safety monitoring labs overdue
  const r6 = byId.get('R6');
  if (r6) {
    for (const med of currentMeds) {
      const spec = dm.drugs[med.drugName.toLowerCase()];
      if (!spec) continue;
      // Only check if patient has been on the drug for at least half the monitoring interval
      if (daysBetween(new Date(med.startDate), referenceDate) < Math.min(30, spec.interval_days)) continue;

      const missingLabs: string[] = [];
      const labIds: string[] = [];
      let oldestAgeDays = 0;
      let overdueSince: Date | null = null;

      for (const labCode of spec.required_labs) {
        const labs = sortedByCode(patient.observations, labCode);
        const latestLab = labs.at(-1);
        if (!latestLab) {
          missingLabs.push(labCode);
          oldestAgeDays = Math.max(oldestAgeDays, spec.interval_days + 1);
          const due = new Date(new Date(med.startDate).getTime() + spec.interval_days * MS_PER_DAY);
          if (!overdueSince || due < overdueSince) overdueSince = due;
        } else {
          const age = daysBetween(new Date(latestLab.observedAt), referenceDate);
          if (age > spec.interval_days) {
            missingLabs.push(labCode);
            labIds.push(latestLab.id);
            oldestAgeDays = Math.max(oldestAgeDays, age);
            const due = new Date(new Date(latestLab.observedAt).getTime() + spec.interval_days * MS_PER_DAY);
            if (!overdueSince || due < overdueSince) overdueSince = due;
          }
        }
      }

      if (missingLabs.length > 0) {
        flags.push(
          makeFlag(
            r6,
            `Safety labs overdue (${med.drugName})`,
            interpolate(r6.prompt_template, {
              drug: med.drugName,
              missing_labs: missingLabs.join(', '),
              interval_days: spec.interval_days,
            }),
            [med.id, ...labIds],
            {
              drug: med.drugName,
              missingLabs: missingLabs.join(', '),
              intervalDays: spec.interval_days,
              daysSinceLastLab: oldestAgeDays,
            },
            overdueSince,
          ),
        );
        break; // One consolidated safety flag per patient to reduce alert fatigue
      }
    }
  }

  // R7: Possible flare after taper
  const r7 = byId.get('R7');
  if (r7 && dasList.length >= 2) {
    const windowDays = r7.windows?.post_taper_days ?? 180;
    const lookback = r7.windows?.lookback_days ?? 365;
    const minRise = Number(r7.thresholds?.min_das28_rise ?? 0.6);
    const flareGte = Number(r7.thresholds?.flare_das28_gte ?? 2.6);

    const taperedMed = patient.medications
      .filter((m) => m.status === 'tapered' && daysBetween(new Date(m.startDate), referenceDate) <= lookback)
      .sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime())[0];

    if (taperedMed) {
      const taperDate = new Date(taperedMed.startDate);
      const preDas = [...dasList].reverse().find((o) => new Date(o.observedAt) <= taperDate);
      // The first measurement after the taper that shows a flare (not merely the first one).
      const postDas = dasList.find((o) => {
        const d = daysBetween(taperDate, new Date(o.observedAt));
        return d > 0 && d <= windowDays && preDas !== undefined && o.valueNum! - preDas.valueNum! >= minRise && o.valueNum! >= flareGte;
      });
      if (preDas && postDas) {
        const rise = Math.round((postDas.valueNum! - preDas.valueNum!) * 100) / 100;
        const postDays = daysBetween(taperDate, new Date(postDas.observedAt));
        if (rise >= minRise && postDas.valueNum! >= flareGte) {
          flags.push(
            makeFlag(
              r7,
              'Possible flare after taper',
              interpolate(r7.prompt_template, {
                drug: taperedMed.drugName,
                pre_das28: preDas.valueNum!,
                post_das28: postDas.valueNum!,
                days: postDays,
              }),
              [taperedMed.id, preDas.id, postDas.id],
              {
                drug: taperedMed.drugName,
                preDas28: preDas.valueNum!,
                postDas28: postDas.valueNum!,
                das28Rise: rise,
                daysPostTaper: postDays,
              },
              new Date(postDas.observedAt),
            ),
          );
        }
      }
    }
  }

  // R8: Data gap (missing disease-activity follow-up)
  const r8 = byId.get('R8');
  if (r8) {
    const maxGap = r8.windows?.max_gap_days ?? 210;
    const latestActivity = latestDas ?? latestCdai;
    if (!latestActivity) {
      flags.push(
        makeFlag(
          r8,
          'Missing follow-up data',
          'Missing follow-up data: no structured disease-activity score recorded.',
          [],
          { daysSinceLastScore: -1, maxGapDays: maxGap },
        ),
      );
    } else {
      const gap = daysBetween(new Date(latestActivity.observedAt), referenceDate);
      if (gap > maxGap) {
        flags.push(
          makeFlag(
            r8,
            'Missing follow-up data',
            interpolate(r8.prompt_template, { days: gap }),
            [latestActivity.id],
            { daysSinceLastScore: gap, maxGapDays: maxGap, lastObservedAt: latestActivity.observedAt },
            new Date(new Date(latestActivity.observedAt).getTime() + maxGap * MS_PER_DAY),
          ),
        );
      }
    }
  }

  // ---------------------------------------------------------------- safety rules (R9–R12)
  const at = (o: { observedAt: string }) => new Date(o.observedAt).getTime();
  const ofCode = (code: string) => patient.observations.filter((o) => o.code === code).sort((a, b) => at(a) - at(b));
  /** When the patient began the drug (its first regimen), not the latest dose change. */
  const courseStart = (drug: string) => new Date(Math.min(...patient.medications.filter((m) => m.drugName === drug).map((m) => new Date(m.startDate).getTime())));
  const emaKey = (drug: string) => `EMA-${drug.toUpperCase()}`;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const birth = new Date(patient.birthDate);
  const ageAt = (d: Date) => (d.getTime() - birth.getTime()) / (365.25 * MS_PER_DAY);
  const turned = (years: number) => new Date(Date.UTC(birth.getUTCFullYear() + years, birth.getUTCMonth(), birth.getUTCDate()));
  /** Current advanced therapies, one per drug, most recently begun first. */
  const advancedCourses = (classes: string[]) =>
    [...new Map(currentMeds.filter((m) => classes.includes(m.drugClass)).map((m) => [m.drugName, m])).values()]
      .map((m) => ({ med: m, start: courseStart(m.drugName) }))
      .sort((a, b) => b.start.getTime() - a.start.getTime());

  // R9: Pre-treatment screening not documented for a recently started bDMARD/tsDMARD.
  const r9 = byId.get('R9');
  if (r9) {
    const before = r9.windows?.screening_before_start_days ?? 180;
    const grace = r9.windows?.grace_after_start_days ?? 14;
    const recent = r9.windows?.recent_start_days ?? 365;
    const required = (r9.thresholds?.required_screens ?? {}) as Record<string, string[]>;
    for (const { med, start } of advancedCourses(r9.target_drug_classes ?? ['bDMARD', 'tsDMARD'])) {
      const since = daysBetween(start, referenceDate);
      if (since < grace || since > recent) continue;
      const need = required[med.drugName] ?? required.default ?? Object.keys(SCREENING);
      const from = start.getTime() - before * MS_PER_DAY;
      const found = need.map((code) => ofCode(code).filter((o) => at(o) >= from).at(-1) ?? null);
      const missing = need.filter((_, i) => !found[i]);
      if (!missing.length) continue;
      const names = missing.map((c) => SCREENING[c] ?? c);
      flags.push(
        makeFlag(
          r9,
          `Pre-treatment screening not documented (${med.drugName})`,
          interpolate(r9.prompt_template, { drug: med.drugName, start: iso(start), missing: names.join(', ') }),
          [med.id, ...found.filter((o): o is TimelineObservation => !!o).map((o) => o.id)],
          { drug: med.drugName, startedOn: iso(start), daysSinceStart: since, missing: missing.join(', '), documented: need.filter((_, i) => found[i]).join(', ') || 'none' },
          new Date(start.getTime() + grace * MS_PER_DAY),
          emaKey(med.drugName),
        ),
      );
      break; // one screening flag per patient
    }
  }

  // R10: A drug contraindicated in pregnancy (or within its washout) with documented pregnancy plans or pregnancy.
  const r10 = byId.get('R10');
  if (r10) {
    const statuses = (r10.thresholds?.statuses ?? ['planning_pregnancy', 'pregnant']) as string[];
    const washout = (r10.thresholds?.washout_days ?? {}) as Record<string, number>;
    const elimination = (r10.thresholds?.elimination ?? {}) as Record<string, { code: string; below: number; count: number }>;
    const status = ofCode(REPRO_STATUS).at(-1);
    if (status && statuses.includes(status.valueText ?? '')) {
      type Exposure = { drug: string; med: TimelineMedication; active: boolean; stoppedDays: number | null };
      const exposures: Exposure[] = [];
      for (const drug of Object.keys(washout)) {
        const regimens = patient.medications.filter((m) => m.drugName === drug);
        if (!regimens.length) continue;
        const current = currentMeds.find((m) => m.drugName === drug);
        if (current) { exposures.push({ drug, med: current, active: true, stoppedDays: null }); continue; }
        const last = regimens.reduce((a, b) => (new Date(b.endDate ?? b.startDate) > new Date(a.endDate ?? a.startDate) ? b : a));
        if (!last.endDate) continue;
        const ended = new Date(last.endDate);
        const stoppedDays = daysBetween(ended, referenceDate);
        if (stoppedDays > washout[drug]!) continue;
        // Leflunomide: exposure ends once enough low metabolite levels are documented after stopping.
        const el = elimination[drug];
        if (el && ofCode(el.code).filter((o) => at(o) >= ended.getTime() && o.valueNum !== null && o.valueNum < el.below).length >= el.count) continue;
        exposures.push({ drug, med: last, active: false, stoppedDays });
      }
      const e = exposures.find((x) => x.active) ?? exposures.sort((a, b) => a.stoppedDays! - b.stoppedDays!)[0];
      if (e) {
        const statusText = (REPRO[status.valueText!] ?? status.valueText!).toLowerCase();
        const days = washout[e.drug]!;
        const washoutText = elimination[e.drug] ? `until two levels below ${elimination[e.drug]!.below} mg/L, otherwise ${Math.round(days / 365)} years` : days >= 60 ? `${Math.round(days / 30)} months` : days >= 14 ? `${Math.round(days / 7)} weeks` : `${days} days`;
        const exposure = e.active ? 'currently taking' : `stopped ${e.stoppedDays} days ago`;
        flags.push(
          makeFlag(
            r10,
            `Contraindicated in pregnancy: ${e.drug} (${statusText})`,
            interpolate(r10.prompt_template, { drug: e.drug, status: statusText, exposure, washout: washoutText }),
            [e.med.id, status.id],
            { drug: e.drug, status: status.valueText!, statusRecordedOn: iso(new Date(status.observedAt)), exposure: e.active ? 'current' : 'within washout', daysSinceStopped: e.stoppedDays, washoutDays: days },
            new Date(Math.max(at(status), e.active ? new Date(e.med.startDate).getTime() : at(status))),
            emaKey(e.drug),
          ),
        );
      }
    }
  }

  // R11: Vaccinations not documented on advanced therapy.
  const r11 = byId.get('R11');
  if (r11) {
    const course = advancedCourses(r11.target_drug_classes ?? ['bDMARD', 'tsDMARD'])[0];
    const minDays = r11.windows?.min_days_on_therapy ?? 30;
    if (course && daysBetween(course.start, referenceDate) >= minDays) {
      const zClasses = (r11.thresholds?.zoster_drug_classes ?? ['tsDMARD']) as string[];
      const zAge = Number(r11.thresholds?.zoster_min_age ?? 65);
      const pneumo = ofCode('VACC-PNEUMO').at(-1);
      const zoster = ofCode('VACC-ZOSTER').at(-1);
      const zByDrug = zClasses.includes(course.med.drugClass);
      const zNeeded = zByDrug || ageAt(referenceDate) >= zAge;
      const missing = [...(!pneumo ? ['VACC-PNEUMO'] : []), ...(zNeeded && !zoster ? ['VACC-ZOSTER'] : [])];
      if (missing.length) {
        const due = course.start.getTime() + minDays * MS_PER_DAY;
        // Zoster needed only by age: from the birthday, unless pneumococcal is missing too.
        const onset = !pneumo || zByDrug ? due : Math.max(due, turned(zAge).getTime());
        flags.push(
          makeFlag(
            r11,
            'Vaccinations not documented',
            interpolate(r11.prompt_template, { drug: course.med.drugName, missing: missing.map((c) => VACCINES[c]!.toLowerCase()).join(' or ') }),
            [course.med.id, ...[pneumo, zoster].filter((o): o is TimelineObservation => !!o).map((o) => o.id)],
            { drug: course.med.drugName, missing: missing.join(', '), zosterIndicated: zNeeded ? (zByDrug ? 'JAK inhibitor' : `age ${zAge}+`) : 'no', age: Math.floor(ageAt(referenceDate)) },
            new Date(onset),
          ),
        );
      }
    }
  }

  // R12: A JAK inhibitor in a patient with an EMA 2023 risk factor.
  const r12 = byId.get('R12');
  if (r12) {
    const course = advancedCourses(r12.target_drug_classes ?? ['tsDMARD'])[0];
    if (course) {
      const minAge = Number(r12.thresholds?.min_age ?? 65);
      const riskComorb = (r12.thresholds?.comorbidities ?? []) as string[];
      const age = ageAt(referenceDate);
      const factors = [
        ...(age >= minAge ? [`age ${Math.floor(age)}`] : []),
        ...(r12.thresholds?.smoker !== false && patient.smoker ? ['smoker'] : []),
        ...patient.comorbidities.filter((c) => riskComorb.includes(c)).map((c) => c.replace(/_/g, ' ')),
      ];
      if (factors.length) {
        const onlyAge = factors.length === 1 && age >= minAge;
        flags.push(
          makeFlag(
            r12,
            `JAK inhibitor with risk factors (${course.med.drugName})`,
            interpolate(r12.prompt_template, { drug: course.med.drugName, factors: factors.join(', ') }),
            [course.med.id],
            { drug: course.med.drugName, factors: factors.join(', '), age: Math.floor(age), startedOn: iso(course.start) },
            new Date(onlyAge ? Math.max(course.start.getTime(), turned(minAge).getTime()) : course.start.getTime()),
            'EMA-JAKI',
          ),
        );
      }
    }
  }

  return flags;
}
