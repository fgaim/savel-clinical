/**
 * Versioned clinical configuration loader (Principle 3: everything clinical is configurable).
 * Reads YAML files from config/rules, config/drugs, config/synthetic, and config/knowledge. The
 * ruleset the engine runs comes from the active RuleSet version in the database (clinical/rules/active.ts);
 * the file is its first version.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { z } from 'zod';

function resolveConfigFile(relPath: string): string {
  const candidates = [
    ...(process.env.CLINICAL_CONFIG_DIR ? [path.resolve(process.env.CLINICAL_CONFIG_DIR, relPath)] : []),
    path.resolve(process.cwd(), 'config', relPath),
    path.resolve(process.cwd(), '..', 'config', relPath),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`Clinical config file not found: config/${relPath}`);
  return found;
}

const RuleDefSchema = z.object({
  id: z.string(),
  version: z.string(),
  name: z.string(),
  validation_status: z.string(),
  severity: z.enum(['INFO', 'AMBER', 'RED']),
  description: z.string(),
  citation_key: z.string(),
  citation_text: z.string(),
  windows: z.record(z.string(), z.number()).optional(),
  thresholds: z.record(z.string(), z.any()).optional(),
  target_drug_classes: z.array(z.string()).optional(),
  prompt_template: z.string(),
  /** Prompts for a rule's other bases, keyed by basis (e.g. R2 `not_assessed`); `prompt_template` is the main one. */
  prompt_templates: z.record(z.string(), z.string()).optional(),
});

export const RulesetSchema = z.object({
  ruleset: z.object({
    id: z.string(),
    version: z.string(),
    validation_status: z.string(),
    disease: z.string(),
    last_updated: z.string(),
    note: z.string(),
    /** What changed in this version and why (prefills the draft's changelog). */
    change_note: z.string().optional(),
  }),
  rules: z.array(RuleDefSchema),
});

export type RuleDef = z.infer<typeof RuleDefSchema>;
export type RulesetConfig = z.infer<typeof RulesetSchema>;

const DrugMonitoringSchema = z.object({
  version: z.string(),
  validation_status: z.string(),
  drugs: z.record(
    z.string(),
    z.object({
      drug_class: z.enum(['csDMARD', 'glucocorticoid', 'bDMARD', 'tsDMARD']),
      interval_days: z.number(),
      required_labs: z.array(z.string()),
      citation: z.string(),
    }),
  ),
});

export type DrugMonitoringConfig = z.infer<typeof DrugMonitoringSchema>;

const Archetype = z.object({ weight: z.number(), inertia: z.number(), taper_propensity: z.number(), lab_adherence: z.number(), visit_adherence: z.number(), gc_persistence: z.number() });
const DrugEffect = z.object({ class: z.enum(['csDMARD', 'glucocorticoid', 'bDMARD', 'tsDMARD']), effect: z.number(), response_rate: z.number() });

const SyntheticCohortSchema = z.object({
  version: z.string(),
  validation_status: z.string(),
  default_seed: z.number(),
  default_cohort_size: z.number(),
  followup_years_min: z.number(),
  followup_years_max: z.number(),
  regions: z.record(z.string(), z.number()),
  demographics: z.object({
    female_share: z.number(),
    age_at_diagnosis_mean: z.number(),
    age_at_diagnosis_sd: z.number(),
    rf_positive_share: z.number(),
    acpa_positive_share: z.number(),
    smoker_share: z.number(),
    comorbidity_prevalence: z.record(z.string(), z.number()),
  }),
  archetypes: z.record(z.string(), Archetype),
  disease: z.object({
    baseline_das28_mean: z.number(),
    baseline_das28_sd: z.number(),
    untreated_drift_per_month: z.number(),
    ar_pull_per_month: z.number(),
    monthly_noise_sd: z.number(),
    flare_rate_per_year: z.number(),
    flare_magnitude_mean: z.number(),
    flare_decay_per_month: z.number(),
    post_taper_flare_multiplier: z.number(),
    measurement_noise_sd: z.number(),
    taper_flare_risk_factors: z.record(z.string(), z.number()).default({}),
  }),
  drug_effects: z.record(z.string(), z.union([DrugEffect, z.number()])),
  clinic: z.object({
    visit_interval_active_days: z.tuple([z.number(), z.number()]),
    visit_interval_stable_days: z.tuple([z.number(), z.number()]),
    nurse_visit_share: z.number(),
    telephone_share: z.number(),
    min_days_on_therapy_before_change: z.number(),
    gc_bridge_mg: z.number(),
    gc_bridge_days: z.number(),
    tapering_review_documented_share: z.number(),
    jak_avoid_if_risk: z.boolean(),
    adverse_event_rate_per_year: z.number(),
    appointments_horizon_days: z.number(),
  }),
  notes: z.object({ swedish_share: z.number(), conflict_rate: z.number(), omission_rate: z.number(), abbreviation_rate: z.number() }),
  /** Safety and prevention care process (rules R9–R12): screening, vaccinations, pregnancy plans, JAK inhibitor choice. */
  safety: z.object({
    screening_documented_share: z.number().default(0.82),
    screening_external_share: z.number().default(0.08),
    screening_catch_up_per_visit: z.number().default(0.5),
    pneumo_at_diagnosis_share: z.number().default(0.25),
    pneumo_at_advanced_start_share: z.number().default(0.6),
    zoster_at_start_share: z.number().default(0.45),
    vaccine_external_share: z.number().default(0.08),
    vaccine_catch_up_per_visit: z.number().default(0.25),
    zoster_min_age: z.number().default(65),
    pregnancy_plan_per_visit: z.number().default(0.03),
    pregnancy_plan_age: z.tuple([z.number(), z.number()]).default([20, 42]),
    teratogen_review_at_plan_share: z.number().default(0.65),
    teratogen_review_next_visit_share: z.number().default(0.6),
    leflunomide_elimination_share: z.number().default(0.85),
    planning_months: z.tuple([z.number(), z.number()]).default([4, 14]),
    pregnancy_share: z.number().default(0.55),
    pregnancy_months: z.number().default(9),
    teratogen_washout_days: z.record(z.string(), z.number()).default({ methotrexate: 180, leflunomide: 730, tofacitinib: 28, baricitinib: 7, upadacitinib: 28 }),
    jak_risk_override_share: z.number().default(0.15),
  }).prefault({}),
  labs: z.object({
    draw_days_before_visit: z.tuple([z.number(), z.number()]),
    reference_ranges: z.record(z.string(), z.tuple([z.number(), z.number(), z.string()])),
  }),
});

export type SyntheticCohortConfig = z.infer<typeof SyntheticCohortSchema>;

let cachedRuleset: RulesetConfig | null = null;
let cachedDrugs: DrugMonitoringConfig | null = null;
let cachedSynthetic: SyntheticCohortConfig | null = null;

/** Parse and validate a ruleset YAML document (a RuleSet version from the database, or a file). */
export function parseRulesetYaml(yaml: string): RulesetConfig {
  return RulesetSchema.parse(parseYaml(yaml));
}

/** The repository's default ruleset file as text (seeds the first RuleSet version). */
export function defaultRulesetYaml(): string {
  return readFileSync(resolveConfigFile('rules/ra-rules.v1.yaml'), 'utf8');
}

export function loadRuleset(fresh = false): RulesetConfig {
  if (!cachedRuleset || fresh) {
    const raw = parseYaml(readFileSync(resolveConfigFile('rules/ra-rules.v1.yaml'), 'utf8'));
    cachedRuleset = RulesetSchema.parse(raw);
  }
  return cachedRuleset;
}

export function loadDrugMonitoring(fresh = false): DrugMonitoringConfig {
  if (!cachedDrugs || fresh) {
    const raw = parseYaml(readFileSync(resolveConfigFile('drugs/ra-monitoring.v1.yaml'), 'utf8'));
    cachedDrugs = DrugMonitoringSchema.parse(raw);
  }
  return cachedDrugs;
}

export function loadSyntheticConfig(fresh = false): SyntheticCohortConfig {
  if (!cachedSynthetic || fresh) {
    const raw = parseYaml(readFileSync(resolveConfigFile('synthetic/ra-cohort.v2.yaml'), 'utf8'));
    cachedSynthetic = SyntheticCohortSchema.parse(raw);
  }
  return cachedSynthetic;
}
