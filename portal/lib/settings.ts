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
  group: 'Models' | 'Budget' | 'Clinical' | 'Email' | 'Schedules' | 'Pipeline' | 'Features';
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
  // Models: every call goes through LMGuard; each clinical task can have its own model.
  { key: 'llm.primary', group: 'Models', label: 'Primary model', help: 'Used for every task unless a task has its own model below.', kind: 'model', env: 'CLINICAL_LLM_MODEL_PRIMARY', default: 'gpt-6-luna-pro' },
  { key: 'llm.secondary', group: 'Models', label: 'Secondary model', help: 'Fallback when the primary is rate-limited or down.', kind: 'model', env: 'CLINICAL_LLM_MODEL_FALLBACK', default: 'glm-5.3-flash' },
  { key: 'llm.model.extraction', group: 'Models', label: 'Note extraction model', help: 'Reads clinical notes into structured facts with source spans (high volume: one call per note). Blank uses the primary.', kind: 'model-optional', default: '' },
  { key: 'llm.model.summary', group: 'Models', label: 'Pre-visit summary model', help: 'Writes the one-page pre-visit brief from timeline data and active flags. Blank uses the primary.', kind: 'model-optional', default: '' },
  { key: 'llm.model.explanation', group: 'Models', label: 'Flag explanation model', help: 'Explains a flag in plain language from its record and citation. Blank uses the summary model.', kind: 'model-optional', default: '' },
  { key: 'llm.model.verifier', group: 'Models', label: 'Claim-verifier model', help: 'Checks every sentence of a summary or explanation against its sources and drops unsupported claims. Blank uses the primary.', kind: 'model-optional', default: '' },
  { key: 'llm.model.chat', group: 'Models', label: 'Assistant model', help: 'The clinical assistant: it searches the patient record and the knowledge base with tools, so choose a model that handles tool calls well. Blank uses the summary model.', kind: 'model-optional', default: '' },
  { key: 'llm.model.brief', group: 'Models', label: 'Clinic brief model', help: 'The weekly clinic brief. One call a week: worth a stronger model. Blank uses the summary model.', kind: 'model-optional', default: '' },
  // Pipeline
  { key: 'llm.enabled', group: 'Pipeline', label: 'AI extraction, summaries and assistant', help: 'Turn off to pause all LLM calls. Rules, flags and the risk model never use an LLM and keep running.', kind: 'boolean', env: 'CLINICAL_LLM_ENABLED', default: true },
  { key: 'llm.cacheOnly', group: 'Pipeline', label: 'Demo mode: serve cached AI outputs', help: 'Summaries, explanations and extractions are served from the cached outputs computed at seed time, so a demo is identical every run and costs nothing. Off: generate live through LMGuard.', kind: 'boolean', env: 'CLINICAL_LLM_CACHE_ONLY', default: false },
  { key: 'extraction.useLlm', group: 'Pipeline', label: 'Extract facts with the LLM', help: 'Off: the deterministic baseline extractor only (regex). On: the LLM extractor runs and the baseline is kept for comparison in Evaluation.', kind: 'boolean', default: true },
  { key: 'summary.verify', group: 'Pipeline', label: 'Verify every summary claim', help: 'Each sentence of a pre-visit summary must map to a timeline source; unsupported sentences are dropped and listed. Recommended on.', kind: 'boolean', default: true },
  // Budget
  { key: 'budget.monthlyUsd', group: 'Budget', label: 'Monthly AI budget', help: 'When this much has been spent on AI in a calendar month, AI work pauses until the next month or until the budget is raised. Rules keep running. Blank: no limit here; LMGuard\'s ceiling still applies.', kind: 'number', min: 1, max: 10000, optional: true, unit: 'USD', default: '' },
  { key: 'chat.dailyMessages', group: 'Budget', label: 'Assistant messages a day', help: 'How many messages each person can send the assistant a day. Admins are not limited.', kind: 'number', min: 1, max: 1000, unit: 'per person', default: '80' },
  { key: 'budget.alertPercent', group: 'Budget', label: 'Warn the admins at', help: 'Admins get a notification once a month when spend passes this share of the monthly budget.', kind: 'number', min: 10, max: 100, unit: '% of the budget', default: '80' },
  // Features
  { key: 'features.assistant', group: 'Features', label: 'Assistant', help: 'The clinical assistant: answers from the patient record and the knowledge base, with passage citations. Off hides it and stops its AI use.', kind: 'boolean', default: true },
  { key: 'features.cohort', group: 'Features', label: 'Cohort insights', help: 'Population view: treat-to-target attainment, tapering-review opportunities, safety-lab compliance.', kind: 'boolean', default: true },
  { key: 'features.risk', group: 'Features', label: 'Experimental risk model', help: 'Shows the experimental post-taper flare risk (trained on synthetic data, not clinically valid) on patient pages.', kind: 'boolean', default: true },
  { key: 'features.patientPortal', group: 'Features', label: 'Patient portal', help: 'Patients sign in to see their own timeline in plain language and answer questionnaires. Patients never see flags or risk scores.', kind: 'boolean', default: true },
  { key: 'features.briefs', group: 'Features', label: 'Clinic briefs', help: 'The weekly clinic brief: what changed across the cohort.', kind: 'boolean', default: true },
  // Clinical
  { key: 'clinical.flagRedNotify', group: 'Clinical', label: 'Notify on new red flags', help: 'The primary clinician gets an in-app notification when a red flag opens for one of their patients.', kind: 'boolean', default: true },
  { key: 'clinical.snoozeDays', group: 'Clinical', label: 'Default snooze', help: 'How long a snoozed flag stays out of the worklist before it returns, unless its data changes first.', kind: 'number', min: 1, max: 180, unit: 'days', default: '30' },
  { key: 'clinical.proReviewDays', group: 'Clinical', label: 'Patient-reported data follow-up', help: 'Questionnaires not reviewed within this many days appear on Today.', kind: 'number', min: 1, max: 60, unit: 'days', default: '7' },
  // Email
  { key: 'email.from', group: 'Email', label: 'Sender address', help: 'Must be on a domain verified in Resend.', kind: 'string', env: 'CLINICAL_EMAIL_FROM', default: 'Savel Clinical <noreply@clinical.savel.ai>' },
  { key: 'email.briefs', group: 'Email', label: 'Email the weekly clinic brief', help: 'Sends the brief to staff who turned it on in Settings. Off, it is still written and shown in the app.', kind: 'boolean', default: true },
  // Schedules
  { key: 'schedule.weeklyBrief', group: 'Schedules', label: 'Weekly clinic brief (UTC cron)', help: 'For example “0 6 * * 1” for Mondays at 06:00 UTC (07:00 Stockholm in winter).', kind: 'cron', env: 'CLINICAL_WEEKLY_BRIEF_CRON', default: '0 6 * * 1' },
  { key: 'schedule.rules', group: 'Schedules', label: 'Rules re-evaluation (UTC cron)', help: 'Re-runs the active rule set over every patient so time-based flags (overdue labs, data gaps) open on time.', kind: 'cron', env: 'CLINICAL_RULES_CRON', default: '0 2 * * *' },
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
  if (def.kind === 'model-optional' && v && v !== SECONDARY_MODEL_CHOICE && !models.includes(v)) throw new Error(`${def.label}: choose a model LMGuard serves`);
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

export type ModelTask = 'extraction' | 'summary' | 'explanation' | 'verifier' | 'chat' | 'brief';

/**
 * Tasks that read like summaries (explanations, the assistant, briefs) follow the summary model when blank.
 */
export const PARENT_TASK: Partial<Record<ModelTask, ModelTask>> = { explanation: 'summary', chat: 'summary', brief: 'summary' };

/**
 * A task routed to the secondary model (savel-core SECONDARY_MODEL_CHOICE). Stored as a reference,
 * not the model's name, so the task follows whatever the secondary is set to, as blank follows the primary.
 */
export const SECONDARY_MODEL_CHOICE = '@secondary';

/**
 * The models a task tries, in order. Its own choice, else its parent task's; blank means the primary.
 * A model is followed by the primary and then the secondary; the secondary choice runs on the
 * secondary and falls back to the primary (or is the primary when no secondary is set).
 */
export function resolveModelChain(own: string, inherited: string, primary: string, secondary: string): string[] {
  const choice = own || inherited;
  const chain = choice === SECONDARY_MODEL_CHOICE ? [secondary, primary] : [choice, primary, secondary];
  return [...new Set(chain.filter(Boolean))];
}

/** Models for a task, from Admin → Configuration → Models (resolveModelChain). */
export async function modelChain(task?: ModelTask): Promise<string[]> {
  const parent = task ? PARENT_TASK[task] : undefined;
  const [own, inherited, primary, secondary] = await Promise.all([
    task ? getSetting<string>(`llm.model.${task}`) : Promise.resolve(''),
    parent ? getSetting<string>(`llm.model.${parent}`) : Promise.resolve(''),
    getSetting<string>('llm.primary'),
    getSetting<string>('llm.secondary'),
  ]);
  return resolveModelChain(own ?? '', inherited ?? '', primary ?? '', secondary ?? '');
}
