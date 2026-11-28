import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { SOURCE_KINDS, KIND_META, type SourceKind } from '@/lib/source-kinds';

/** Turn a name into a free source id: lower-case letters, digits and underscores. */
export async function freeSourceId(name: string): Promise<string> {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'source';
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}_${i}`;
    if (!(await prisma.source.findUnique({ where: { id }, select: { id: true } }))) return id;
  }
}

/**
 * The url and params a kind's form fields describe. Keys the form does not show (YAML-only
 * tuning such as max_videos) are kept from `prev`, so editing in the Portal never drops them.
 */
export function sourceFromForm(kind: SourceKind, f: { main: string; query?: string; prefilter: boolean; timeRange?: string }, prev: Record<string, unknown> = {}): { url: string; params: Record<string, unknown> } {
  const main = f.main.trim();
  const params: Record<string, unknown> = { ...prev };
  let url = '';
  const key = KIND_META[kind].main.key;
  if (key === 'url') url = main;
  else if (key === 'pages') params.pages = main.split('\n').map((x) => x.trim()).filter(Boolean);
  else params[key] = key === 'subreddit' ? main.replace(/^\/?r\//, '') : key === 'channel' ? main.replace(/^@|^https?:\/\/t\.me\/(s\/)?/, '') : main;
  if (kind === 'reddit') { if (f.query?.trim()) params.query = f.query.trim(); else delete params.query; }
  if (kind === 'searxng' && f.timeRange) params.time_range = f.timeRange;
  if (f.prefilter) params.prefilter = true; else delete params.prefilter;
  return { url, params };
}

const SourceDef = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/),
  name: z.string(),
  kind: z.enum(SOURCE_KINDS),
  category: z.string().default('news'),
  tier: z.number().int().min(1).max(3).default(2),
  url: z.string().default(''),
  params: z.record(z.string(), z.unknown()).default({}),
  max_items: z.number().int().optional(),
  max_age_days: z.number().int().optional(),
  interval_minutes: z.number().int().optional(),
  enabled: z.boolean().default(true),
});

const Registry = z.object({
  defaults: z.object({ max_items: z.number().int(), max_age_days: z.number().int(), interval_minutes: z.number().int() }),
  sources: z.array(SourceDef),
});

export function registryPath(): string {
  const candidates = [process.env.ERENA_SOURCES_FILE, path.resolve(process.cwd(), 'config/sources.yaml'), path.resolve(process.cwd(), '../config/sources.yaml')];
  const found = candidates.find((p) => p && existsSync(p));
  if (!found) throw new Error('config/sources.yaml not found');
  return found;
}

/**
 * Upsert the YAML registry into the Source table. YAML creates sources and keeps the ones nobody
 * has touched in the Portal up to date; a source an admin edited or added by hand is left alone.
 * `enabled` is only set on create, so toggling a source in the Portal survives re-seeding.
 * Nothing is ever deleted.
 */
export async function syncSources(): Promise<number> {
  const reg = Registry.parse(loadYaml(readFileSync(registryPath(), 'utf8')));
  const ids = new Set<string>();
  for (const s of reg.sources) {
    if (ids.has(s.id)) throw new Error(`duplicate source id ${s.id}`);
    ids.add(s.id);
    const data = {
      name: s.name,
      kind: s.kind,
      category: s.category,
      tier: s.tier,
      url: s.url,
      params: s.params as object,
      maxItems: s.max_items ?? reg.defaults.max_items,
      maxAgeDays: s.max_age_days ?? reg.defaults.max_age_days,
      intervalMinutes: s.interval_minutes ?? reg.defaults.interval_minutes,
    };
    const existing = await prisma.source.findUnique({ where: { id: s.id }, select: { editedAt: true, createdById: true } });
    if (!existing) await prisma.source.create({ data: { id: s.id, enabled: s.enabled, ...data } });
    else if (!existing.editedAt && !existing.createdById) await prisma.source.update({ where: { id: s.id }, data });
  }
  return reg.sources.length;
}

/** The Sources list's tabs and search as a query, shared by the page and its batch actions. */
export function sourceWhere(f: { q?: string; show?: string }) {
  const q = f.q?.trim();
  return {
    ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { id: { contains: q, mode: 'insensitive' as const } }, { category: { contains: q, mode: 'insensitive' as const } }, { kind: { contains: q, mode: 'insensitive' as const } }] } : {}),
    ...(f.show === 'failing' ? { enabled: true, consecutiveFailures: { gt: 0 } } : f.show === 'off' ? { enabled: false } : f.show === 'on' ? { enabled: true } : {}),
  };
}
