/**
 * Admin-editable platform settings (savel-core's three-tier pattern):
 *   1. a value saved in the Portal (Setting table) wins,
 *   2. else the environment variable,
 *   3. else the schema default.
 * Secrets and infrastructure (keys, URLs, passwords) stay in the environment only.
 */
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';

type Kind = 'string' | 'boolean' | 'model' | 'model-optional' | 'cron' | 'number';

export type SettingDef = {
  key: string;
  group: 'Models' | 'Budget' | 'Briefs' | 'Publishing' | 'Evidence' | 'Email' | 'Schedules' | 'Pipeline' | 'Features';
  label: string;
  help: string;
  kind: Kind;
  env?: string;
  default: string | boolean;
  /** `number`: the allowed range, and whether it may be left blank (stored as text, read with settingNumber). */
  min?: number;
  max?: number;
  optional?: boolean;
  unit?: string;
};

export const SETTINGS: SettingDef[] = [
  { key: 'llm.primary', group: 'Models', label: 'Primary model', help: 'Used for every task unless a task has its own model below.', kind: 'model', env: 'ERENA_LLM_MODEL_PRIMARY', default: 'glm-5.3-flash' },
  { key: 'llm.secondary', group: 'Models', label: 'Secondary model', help: 'Fallback when the primary is rate-limited or down.', kind: 'model', env: 'ERENA_LLM_MODEL_FALLBACK', default: 'deepseek-v4-flash' },
  { key: 'llm.model.triage', group: 'Models', label: 'Triage model', help: 'Labels every collected item (high volume). Blank uses the primary.', kind: 'model-optional', env: 'ERENA_LLM_MODEL_TRIAGE', default: '' },
  { key: 'llm.model.writer', group: 'Models', label: 'Writing model', help: 'Drafts: rebuttals, replies, articles, letters and platform reports. Blank uses the primary.', kind: 'model-optional', env: 'ERENA_LLM_MODEL_WRITER', default: '' },
  { key: 'llm.model.brief', group: 'Models', label: 'Brief model', help: 'Daily and weekly briefs: the analysis of what happened and what to do. Worth a stronger model: one call a day. Blank uses the writing model.', kind: 'model-optional', default: '' },
  { key: 'llm.model.factcheck', group: 'Models', label: 'Fact-check model', help: 'Weighs the evidence on a claim and proposes a verdict. Blank uses the citation-verifier model.', kind: 'model-optional', default: '' },
  { key: 'llm.model.verifier', group: 'Models', label: 'Citation-verifier model', help: 'Checks each factual sentence of a draft against its sources. Blank uses the primary.', kind: 'model-optional', default: '' },
  { key: 'llm.model.chat', group: 'Models', label: 'Warsay model', help: 'Warsay, the assistant: it searches erena with tools and writes as it goes, so choose a model that handles tool calls well. Blank uses the writing model.', kind: 'model-optional', default: '' },
  { key: 'llm.model.analysis', group: 'Models', label: 'Analysis model', help: 'Actor and narrative scans: duplicates, misattributions and noise. Blank uses the triage model.', kind: 'model-optional', default: '' },
  { key: 'llm.enabled', group: 'Pipeline', label: 'AI triage and drafting', help: 'Turn off to pause all LLM calls (collection continues).', kind: 'boolean', env: 'ERENA_LLM_ENABLED', default: true },
  { key: 'drafts.auto', group: 'Pipeline', label: 'Agents draft the response', help: 'When an item is routed to Rebut (shown false or misleading), Flag or Amplify, an agent writes the fitting draft for the team to check. At most 40 a day.', kind: 'boolean', default: true },
  { key: 'factcheck.auto', group: 'Pipeline', label: 'Agents check unverified claims', help: 'Rebut items whose claim is not yet shown false are checked by an agent against the knowledge base and current web sources, within the daily budget (Budget); posts past it are checked by the hourly sweep.', kind: 'boolean', default: true },
  { key: 'factcheck.autoApply', group: 'Pipeline', label: 'Apply strong verdicts on their own', help: 'When the agent\'s evidence is strong, its verdict takes effect at once and the post moves to its queue, marked AI-checked; editors can confirm or overturn it. Off: every verdict waits for an editor.', kind: 'boolean', default: true },
  { key: 'public.siteEnabled', group: 'Publishing', label: 'Public site', help: 'Optional, off by default: erena is not an outlet, members post approved drafts on other platforms. On serves the public pages (/p: fact-checks, about, community sign-up) and shows Fact-checks in the sidebar; off, those pages return “not found” and nothing links to them.', kind: 'boolean', env: 'ERENA_PUBLIC_SITE', default: false },
  { key: 'community.enabled', group: 'Publishing', label: 'Community directory', help: 'Optional, off by default: the opt-in directory of Eritrean professionals (sign-up on the public site, directory in the workspace, moderation in Admin). Off hides all of it; entries are kept, and members can always remove themselves.', kind: 'boolean', env: 'ERENA_COMMUNITY', default: false },
  { key: 'publish.twoPersonRule', group: 'Publishing', label: 'Two-person rule', help: 'On the public site, whoever approved a draft cannot also publish it there.', kind: 'boolean', env: 'ERENA_TWO_PERSON_RULE', default: true },
  { key: 'evidence.wayback', group: 'Evidence', label: 'Archive evidence to the Wayback Machine', help: 'Submits Rebut and Flag URLs to the public Internet Archive. Local snapshots are kept either way.', kind: 'boolean', env: 'ERENA_WAYBACK_ENABLED', default: true },
  { key: 'email.from', group: 'Email', label: 'Sender address', help: 'Must be on a domain verified in Resend. The display name is always erena.fyi.', kind: 'string', env: 'ERENA_EMAIL_FROM', default: 'noreply@erena.fyi' },
  { key: 'email.briefs', group: 'Briefs', label: 'Email the daily brief', help: 'Sends the daily brief to members who turned it on in Settings and to subscribers who chose it. Off, it is still written and shown in erena.', kind: 'boolean', default: true },
  { key: 'email.dailyDelayMin', group: 'Briefs', label: 'Time to correct the daily brief before it is emailed', help: 'Editors can edit it in this window. 0 emails it as soon as it is written.', kind: 'number', min: 0, max: 360, unit: 'minutes', default: '60' },
  { key: 'budget.monthlyUsd', group: 'Budget', label: 'Monthly AI budget', help: 'When erena has spent this much on AI in a calendar month, AI work (triage, drafts, fact-checks, briefs) pauses until the next month or until the budget is raised. Collection goes on. Blank: no erena limit; LMGuard\'s ceiling still applies.', kind: 'number', min: 1, max: 10000, optional: true, unit: 'USD', default: '' },
  { key: 'factcheck.dailyBudget', group: 'Budget', label: 'Agent fact-checks a day', help: 'At most this many checks in any 24 hours: each is one web search (Tavily, falling back to SearXNG) and one model call. Posts past the budget wait for the hourly sweep, not for a person.', kind: 'number', min: 10, max: 1000, unit: 'checks', default: '60' },
  { key: 'chat.dailyMessages', group: 'Budget', label: 'Warsay messages a day', help: 'How many messages each member can send Warsay a day. Admins are not limited.', kind: 'number', min: 1, max: 1000, unit: 'per member', default: '60' },
  { key: 'budget.alertPercent', group: 'Budget', label: 'Warn the admins at', help: 'Admins get a notification once a month when spend passes this share of the monthly budget.', kind: 'number', min: 10, max: 100, unit: '% of the budget', default: '80' },
  // Features (E149): what appears in the sidebar. Hiding is not disabling: pages still open
  // from links, and collection, triage and analysis keep running.
  { key: 'features.claims', group: 'Features', label: 'Claims', help: 'The claim registry (the same claim across posts, with its verdict).', kind: 'boolean', default: false },
  { key: 'features.narratives', group: 'Features', label: 'Narratives', help: 'The narrative radar: stories week by week, where they started and how fast they move.', kind: 'boolean', default: true },
  { key: 'features.network', group: 'Features', label: 'Networks', help: 'Coordination clusters and account flags.', kind: 'boolean', default: false },
  { key: 'features.entities', group: 'Features', label: 'Actors', help: 'The registry of people, organizations, outlets and accounts behind posts.', kind: 'boolean', default: true },
  { key: 'features.watch', group: 'Features', label: 'Watch', help: 'Watch topics that raise matching posts and must be covered in the brief.', kind: 'boolean', default: false },
  { key: 'features.chat', group: 'Features', label: 'Warsay', help: 'The assistant that answers from erena\'s posts, narratives, actors, briefs and knowledge base, and drafts with you. Off hides it and stops its AI use.', kind: 'boolean', default: true },
  { key: 'features.knowledge', group: 'Features', label: 'Knowledge base', help: 'The evidence library drafts and fact-checks cite.', kind: 'boolean', default: true },
  { key: 'schedule.dailyBrief', group: 'Schedules', label: 'Daily brief (UTC cron)', help: 'For example “0 3 * * *” for 03:00 UTC (06:00 Asmara) every day.', kind: 'cron', env: 'ERENA_DAILY_BRIEF_CRON', default: '0 3 * * *' },
  { key: 'schedule.weeklyBrief', group: 'Schedules', label: 'Weekly digest (UTC cron)', help: 'For example “0 9 * * 5” for Fridays at 09:00 UTC.', kind: 'cron', env: 'ERENA_WEEKLY_BRIEF_CRON', default: '0 9 * * 5' },
];

const BY_KEY = new Map(SETTINGS.map((s) => [s.key, s]));
let cache: { at: number; values: Map<string, unknown> } | null = null;
const TTL_MS = 30_000;

async function stored(): Promise<Map<string, unknown>> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const rows = await prisma.setting.findMany().catch(() => []);
    cache = { at: Date.now(), values: new Map(rows.map((r) => [r.key, r.value])) };
  }
  return cache.values;
}

function fromEnv(def: SettingDef): string | boolean | undefined {
  const raw = def.env ? process.env[def.env] : undefined;
  if (raw === undefined || raw === '') return undefined;
  return def.kind === 'boolean' ? raw === 'true' : raw;
}

export async function getSetting<T extends string | boolean>(key: string): Promise<T> {
  const def = BY_KEY.get(key);
  if (!def) throw new Error(`unknown setting ${key}`);
  const v = (await stored()).get(key);
  if (v !== undefined && v !== null) return v as T;
  return (fromEnv(def) ?? def.default) as T;
}

/** Where each value comes from, for the admin page. */
export async function describeSettings() {
  const s = await stored();
  return Promise.all(SETTINGS.map(async (d) => ({ ...d, value: await getSetting(d.key), source: s.has(d.key) ? 'portal' : fromEnv(d) !== undefined ? 'environment' : 'default' })));
}

const CRON = /^(\S+\s+){4}\S+$/;

export function validate(def: SettingDef, raw: FormDataEntryValue | null, models: string[]): string | boolean {
  if (def.kind === 'boolean') return raw === 'on' || raw === 'true';
  const v = String(raw ?? '').trim();
  if (def.kind === 'model' && !models.includes(v)) throw new Error(`${def.label}: choose a model LMGuard serves`);
  if (def.kind === 'model-optional' && v && !models.includes(v)) throw new Error(`${def.label}: choose a model LMGuard serves`);
  if (def.kind === 'cron' && !CRON.test(v)) throw new Error(`${def.label}: expected five cron fields`);
  if (def.kind === 'string' && !v) throw new Error(`${def.label}: required`);
  if (def.kind === 'number') {
    if (!v && def.optional) return '';
    const n = Number(v);
    if (!v || !Number.isFinite(n) || (def.min !== undefined && n < def.min) || (def.max !== undefined && n > def.max)) throw new Error(`${def.label}: a number from ${def.min ?? '…'} to ${def.max ?? '…'}`);
    return String(n);
  }
  return v;
}

/** A `number` setting as a number, or null when it is blank (optional) or not a number. */
export async function settingNumber(key: string): Promise<number | null> {
  const v = String(await getSetting<string>(key)).trim();
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

export async function saveSettings(values: Record<string, string | boolean>, userId: string) {
  for (const [key, value] of Object.entries(values)) {
    await prisma.setting.upsert({ where: { key }, create: { key, value: value as Prisma.InputJsonValue, updatedById: userId }, update: { value: value as Prisma.InputJsonValue, updatedById: userId } });
  }
  cache = null;
}

export async function resetSetting(key: string) {
  await prisma.setting.deleteMany({ where: { key } });
  cache = null;
}

export type ModelTask = 'triage' | 'writer' | 'verifier' | 'brief' | 'factcheck' | 'analysis' | 'chat';

/**
 * The newer tasks split off an older one (briefs from writing, fact-checks from verifying, scans
 * from triage): blank, they use that task's model, so a model chosen before the split still applies.
 */
export const PARENT_TASK: Partial<Record<ModelTask, ModelTask>> = { brief: 'writer', factcheck: 'verifier', analysis: 'triage', chat: 'writer' };

/** Models for a task: the task's own model (if set), its parent task's, then primary, then secondary. */
export async function modelChain(task?: ModelTask): Promise<string[]> {
  const parent = task ? PARENT_TASK[task] : undefined;
  const [own, inherited, primary, secondary] = await Promise.all([
    task ? getSetting<string>(`llm.model.${task}`) : Promise.resolve(''),
    parent ? getSetting<string>(`llm.model.${parent}`) : Promise.resolve(''),
    getSetting<string>('llm.primary'),
    getSetting<string>('llm.secondary'),
  ]);
  return [...new Set([own || inherited, primary, secondary].filter(Boolean))];
}
