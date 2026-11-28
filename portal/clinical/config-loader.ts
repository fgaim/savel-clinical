/**
 * Versioned clinical configuration loader (Principle 3: everything clinical is configurable).
 * Reads YAML files from config/rules, config/drugs, config/synthetic, and config/knowledge.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { z } from 'zod';

function resolveConfigFile(relPath: string): string {
  const candidates = [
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
});

const RulesetSchema = z.object({
  ruleset: z.object({
    id: z.string(),
    version: z.string(),
    validation_status: z.string(),
    disease: z.string(),
    last_updated: z.string(),
    note: z.string(),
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

const SyntheticCohortSchema = z.object({
  version: z.string(),
  validation_status: z.string(),
  default_seed: z.number(),
  default_cohort_size: z.number(),
  followup_years_min: z.number(),
  followup_years_max: z.number(),
  regions: z.array(z.string()),
  scenario_weights: z.record(z.string(), z.number()),
  realism_parameters: z.object({
    female_share: z.number(),
    rf_positive_share: z.number(),
    acpa_positive_share: z.number(),
    note_conflict_rate: z.number(),
    swedish_note_share: z.number(),
  }),
});

export type SyntheticCohortConfig = z.infer<typeof SyntheticCohortSchema>;

let cachedRuleset: RulesetConfig | null = null;
let cachedDrugs: DrugMonitoringConfig | null = null;
let cachedSynthetic: SyntheticCohortConfig | null = null;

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
    const raw = parseYaml(readFileSync(resolveConfigFile('synthetic/ra-cohort.v1.yaml'), 'utf8'));
    cachedSynthetic = SyntheticCohortSchema.parse(raw);
  }
  return cachedSynthetic;
}
