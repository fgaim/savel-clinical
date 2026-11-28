/**
 * Generic prompt registry (adapted from erena.fyi).
 * Domain packages register their PromptDefs here; admin overrides in DB replace only the
 * editable template, while code-locked `fixed` guardrails are always appended.
 */
import { prisma } from '@/lib/prisma';
import { createLogger } from '@/lib/logger';

const log = createLogger('prompts');

export type PromptDef = {
  key: string;
  version: string;
  group: string;
  label: string;
  description: string;
  template: string;
  placeholders: string[];
  fixed?: string;
};

const registry = new Map<string, PromptDef>();

export function registerPrompts(defs: PromptDef[]) {
  for (const d of defs) registry.set(d.key, d);
}

export function listPrompts(): PromptDef[] {
  return [...registry.values()];
}

export function getPromptDef(key: string): PromptDef | undefined {
  return registry.get(key);
}

let cache: { at: number; values: Map<string, { template: string; version: number }> } | null = null;
const TTL_MS = 30_000;

async function overrides() {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const rows = await prisma.promptOverride.findMany().catch((e) => {
      log.warn({ err: (e as Error).message }, 'prompt overrides unavailable; using defaults');
      return [];
    });
    cache = {
      at: Date.now(),
      values: new Map(rows.map((r) => [r.key, { template: r.template, version: r.version }])),
    };
  }
  return cache.values;
}

export function clearPromptCache() {
  cache = null;
}

export async function resolvePrompt(
  key: string,
  vars: Record<string, string> = {},
): Promise<{ text: string; version: string; source: 'default' | 'override' }> {
  const def = registry.get(key);
  if (!def) throw new Error(`unknown prompt key: ${key}`);
  const o = (await overrides()).get(key);
  let text = o ? o.template : def.template;
  for (const [name, value] of Object.entries(vars)) {
    text = text.replaceAll(`{{${name}}}`, value);
  }
  const full = def.fixed ? `${text}\n\n${def.fixed}` : text;
  return {
    text: full,
    version: o ? `${def.version}-override.${o.version}` : def.version,
    source: o ? 'override' : 'default',
  };
}
