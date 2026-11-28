/**
 * Prompt registry (after Savel's Prompt Manager). Every LLM prompt lives here with a key; an
 * admin can override the editable part at runtime (Admin → Prompts), and code always appends the
 * fixed part: the citation rule and reply formats that the pipeline parses. Resolution:
 * database override → code default. Placeholders like {{topics}} are filled at call time; an
 * override must keep every required one.
 *
 * Prompts ask; code decides. An override changes what the model is asked, never how code acts on
 * the answer. Overriding a gated prompt runs the evaluation automatically. Every call records the
 * prompt's version (a hash of the text in force), so each output traces to the exact prompt.
 */
import { createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { CITATION_RULE } from '@/lib/citations';
import { createLogger } from '@/lib/logger';

const log = createLogger('prompts');

export type PromptDef = {
  key: string;
  group: string;
  label: string;
  description: string;
  template: string;
  /** Placeholders the code fills; an override must keep each of them. */
  placeholders: string[];
  /** Appended by code after the editable part; shown read-only to admins. */
  fixed?: string;
  /** Release-gated: a change runs the evaluation (both gates must pass). */
  gated?: boolean;
};

/**
 * The registry. Prompts belong to the layer that uses them: the clinical package registers its own
 * (clinical/prompts.ts) so the platform stays generic and can be lifted back into Savel or erena.
 */
export const PROMPTS: PromptDef[] = [];

/** Add prompts to the registry (idempotent by key). */
export function registerPrompts(defs: PromptDef[]) {
  for (const d of defs) {
    if (BY_KEY.has(d.key)) continue;
    PROMPTS.push(d);
    BY_KEY.set(d.key, d);
  }
}

const BY_KEY = new Map<string, PromptDef>();
export const promptDef = (key: string) => BY_KEY.get(key);

// Overrides are cached briefly, like settings; a save clears the cache in this process and the
// workers pick it up within the TTL.
let cache: { at: number; values: Map<string, string> } | null = null;
const TTL_MS = 30_000;

async function overrides(): Promise<Map<string, string>> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const rows = await prisma.promptOverride.findMany().catch((e) => {
      log.warn({ err: (e as Error).message }, 'prompt overrides unavailable; using defaults');
      return [];
    });
    cache = { at: Date.now(), values: new Map(rows.map((r) => [r.key, r.template])) };
  }
  return cache.values;
}

export function clearPromptCache() {
  cache = null;
}

/** The editable part in force for a key, and where it comes from. */
export async function promptSource(key: string): Promise<{ template: string; source: 'override' | 'default' }> {
  const def = BY_KEY.get(key);
  if (!def) throw new Error(`unknown prompt ${key}`);
  const o = (await overrides()).get(key);
  return o ? { template: o, source: 'override' } : { template: def.template, source: 'default' };
}

/** The full prompt for a call: editable part (override or default), placeholders filled, then the fixed part. */
export async function prompt(key: string, vars: Record<string, string> = {}): Promise<string> {
  return (await versionedPrompt(key, vars)).text;
}

/** The version of the prompt in force: d- (code default) or o- (override) plus a hash of its text. */
export async function promptVersion(key: string): Promise<string> {
  const def = BY_KEY.get(key);
  if (!def) throw new Error(`unknown prompt ${key}`);
  const src = await promptSource(key);
  return `${src.source === 'override' ? 'o' : 'd'}-${createHash('sha256').update(src.template + (def.fixed ?? '')).digest('hex').slice(0, 8)}`;
}

/** The prompt text and its version, for calls that record which prompt produced their output. */
export async function versionedPrompt(key: string, vars: Record<string, string> = {}): Promise<{ text: string; version: string; key: string }> {
  const def = BY_KEY.get(key);
  if (!def) throw new Error(`unknown prompt ${key}`);
  let text = (await promptSource(key)).template;
  for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{{${name}}}`, value);
  return { text: def.fixed ? `${text}\n${def.fixed}` : text, version: await promptVersion(key), key };
}

const PLACEHOLDER = /\{\{[a-z_]+\}\}/g;

/** Why an override cannot be saved, or null. Placeholders must be kept, and no unknown ones added. */
export function checkOverride(def: PromptDef, template: string): string | null {
  const t = template.trim();
  if (t.length < 40) return 'The prompt is too short.';
  if (t.length > 40_000) return 'The prompt is too long (40,000 characters at most).';
  const missing = def.placeholders.filter((p) => !t.includes(p));
  if (missing.length) return `Keep ${missing.join(', ')}: the code fills ${missing.length === 1 ? 'it' : 'them'} in at run time.`;
  const unknown = [...new Set(t.match(PLACEHOLDER) ?? [])].filter((p) => !def.placeholders.includes(p));
  if (unknown.length) return `Unknown placeholder ${unknown.join(', ')}. Available: ${def.placeholders.join(', ') || 'none'}.`;
  return null;
}
