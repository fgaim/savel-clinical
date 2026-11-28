/**
 * The rule set the engine runs: the ACTIVE RuleSet version in the database (spec §4.4, rules as
 * versioned configuration). The repository file config/rules/ra-rules.v1.yaml seeds version
 * 1.0.0-draft, active but clinically unvalidated until a clinical lead approves a version.
 */
import { prisma } from '@/lib/prisma';
import { defaultRulesetYaml, parseRulesetYaml, type RulesetConfig } from '@/clinical/config-loader';

let cache: { at: number; version: string; validated: boolean; config: RulesetConfig } | null = null;
const TTL = 30_000;

export function clearActiveRulesetCache() {
  cache = null;
}

/** Seed the first version from the repository file when there is none. */
export async function ensureRuleSets(authorId: string | null = null) {
  if (await prisma.ruleSet.count()) return;
  const yaml = defaultRulesetYaml();
  const cfg = parseRulesetYaml(yaml);
  await prisma.ruleSet.create({
    data: { version: cfg.ruleset.version, status: 'ACTIVE', clinicallyValidated: false, yaml, changelog: 'Initial rule set from published EULAR 2022 / EMA concepts. Default cut-offs; requires clinical validation.', authorId, activatedAt: new Date() },
  });
}

/** The active rule set (parsed), its version and whether a clinical lead approved it. */
export async function activeRuleset(): Promise<{ version: string; validated: boolean; config: RulesetConfig }> {
  if (cache && Date.now() - cache.at < TTL) return cache;
  await ensureRuleSets();
  const rs = await prisma.ruleSet.findFirst({ where: { status: 'ACTIVE' }, orderBy: { activatedAt: 'desc' } });
  const config = parseRulesetYaml(rs!.yaml);
  // Stamp each rule with the set's validation status, so every flag records it.
  const status = rs!.clinicallyValidated ? 'clinically_approved' : 'draft_requires_clinical_validation';
  config.rules = config.rules.map((r) => ({ ...r, version: rs!.version, validation_status: status }));
  cache = { at: Date.now(), version: rs!.version, validated: rs!.clinicallyValidated, config };
  return cache;
}
