/**
 * Probe sources through the collector without ingesting anything.
 *   bun run scripts/check-sources.ts            # all sources in the registry
 *   bun run scripts/check-sources.ts shabait x  # specific ids
 */
import { readFileSync } from 'node:fs';
import { load as loadYaml } from 'js-yaml';
import { registryPath } from '@/lib/sources';
import { config } from '@/lib/config';
import { mentionsEritrea } from '@/lib/lang';

type Def = { id: string; kind: string; url?: string; params?: Record<string, unknown>; max_items?: number; max_age_days?: number; enabled?: boolean };
const reg = loadYaml(readFileSync(registryPath(), 'utf8')) as { defaults: { max_items: number; max_age_days: number }; sources: Def[] };
const wanted = new Set(process.argv.slice(2));
const defs = reg.sources.filter((s) => !wanted.size || wanted.has(s.id));

let bad = 0;
for (const s of defs) {
  const started = Date.now();
  try {
    const res = await fetch(`${config.collectorUrl()}/collect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: s.kind, url: s.url ?? '', params: s.params ?? {}, max_items: s.max_items ?? reg.defaults.max_items, max_age_days: s.max_age_days ?? reg.defaults.max_age_days }),
      signal: AbortSignal.timeout(10 * 60_000),
    });
    const body = (await res.json()) as { items: { title: string; text: string }[]; error?: string };
    const relevant = body.items.filter((i) => mentionsEritrea(`${i.title} ${i.text}`)).length;
    const status = body.error ? 'ERROR' : body.items.length ? 'ok' : 'EMPTY';
    if (body.error && s.enabled !== false) bad++;
    console.log(`${status.padEnd(6)} ${s.id.padEnd(26)} ${String(body.items.length).padStart(4)} items ${String(relevant).padStart(4)} mention Eritrea ${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s${s.enabled === false ? '  (disabled)' : ''}${body.error ? `  ${body.error.split('\n')[0].slice(0, 80)}` : ''}`);
  } catch (e) {
    bad++;
    console.log(`ERROR    ${s.id.padEnd(26)} ${(e as Error).message}`);
  }
}
process.exit(bad ? 1 : 0);
