import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';

const Doc = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/),
  title: z.string(),
  kind: z.enum(['PRIMARY', 'RECORD', 'SECONDARY', 'REFERENCE']),
  tier: z.number().int().min(1).max(3).default(2),
  rationale: z.string().optional(),
  citation: z.string().optional(),
  url: z.string().url().optional(),
  text: z.string().optional(),
  lang: z.string().default('en'),
});
const Registry = z.object({ documents: z.array(Doc) });

function registryPath(): string | null {
  const candidates = [process.env.ERENA_KNOWLEDGE_FILE, path.resolve(process.cwd(), 'config/knowledge.yaml'), path.resolve(process.cwd(), '../config/knowledge.yaml')];
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

/**
 * Upsert the YAML knowledge seed. A document whose URL or inline text changed goes back to
 * PENDING so the worker re-ingests it. Returns ids that need ingesting.
 */
export async function syncKnowledge(): Promise<string[]> {
  const file = registryPath();
  if (!file) return [];
  const reg = Registry.parse(loadYaml(readFileSync(file, 'utf8')));
  const pending: string[] = [];
  for (const d of reg.documents) {
    const existing = await prisma.kbDocument.findUnique({ where: { id: d.id }, select: { url: true, text: true, status: true } });
    const inline = d.text?.replace(/\s+/g, ' ').trim();
    const changed = !existing || existing.url !== (d.url ?? null) || (inline !== undefined && existing.text !== inline);
    const data = { title: d.title, kind: d.kind, url: d.url ?? null, citation: d.citation ?? null, reliabilityTier: d.tier, tierRationale: d.rationale ?? null, lang: d.lang };
    await prisma.kbDocument.upsert({
      where: { id: d.id },
      create: { id: d.id, ...data, text: inline ?? '', status: 'PENDING' },
      update: changed ? { ...data, text: inline ?? '', status: 'PENDING', error: null } : data,
    });
    if (changed || existing?.status === 'PENDING') pending.push(d.id);
  }
  return pending;
}
