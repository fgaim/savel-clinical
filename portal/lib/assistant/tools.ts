/**
 * Tool machinery for the assistant (erena Warsay E191, made generic): a tool is a name, a
 * description, a zod input and a run function. Layers register their own tools (the clinical
 * package registers clinical/assistant/tools.ts); the platform runs them.
 *
 * Every URL in a tool's output becomes a citation ref before the model sees it (R12): the model
 * cites refs and code swaps in the links (lib/citations.ts), so a link in an answer is always real.
 */
import { z } from 'zod';
import type { Role } from '@/generated/prisma/client';
import { Citations } from '@/lib/citations';
import type { ToolSpec } from '@/lib/llm';

export type Caller = { id: string; name: string | null; role: Role };
export type ToolContext = { caller: Caller; about: { kind: string; id: string; label: string } | null };
export type Tool = { name: string; label: string; description: string; input: z.ZodObject; run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<string> };
export type ToolSet = Tool[];

/** The tool list for the model. */
export function toolSpecs(tools: ToolSet): ToolSpec[] {
  return tools.map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: z.toJSONSchema(t.input) as object } }));
}

const TARGET = String.raw`(?:https?:\/\/[^\s<>"')\]]+|\/(?:patients|flags|knowledge|rules|briefs)\/[^\s<>"')\]]+)`;
const MD_LINK = new RegExp(String.raw`\[([^\]]{1,160})\]\((${TARGET})\)`, 'g');
const BARE = new RegExp(TARGET, 'g');

function host(url: string): string {
  try { return url.startsWith('/') ? url.split('/')[1]! : new URL(url).hostname.replace(/^www\./, ''); } catch { return 'source'; }
}

/**
 * Every link in a tool's output becomes a ref (R12), so the model never handles a URL. A Markdown
 * link keeps its text as the ref's label ("DAS28-CRP 4.1 (R3)"); a bare URL is labelled by its site.
 * In-app links (/patients/…#e-…) count too: they are the data points answers cite.
 */
export function urlsToRefs(text: string, cites: Citations): string {
  const linked = text.replace(MD_LINK, (_m, label: string, url: string) => `${label} (${cites.ref(url, label)})`);
  return linked.replace(BARE, (raw) => {
    const url = raw.replace(/[.,;:]+$/, '');
    return `${cites.ref(url, host(url))}${raw.slice(url.length)}`;
  });
}

/** Run one tool call; problems come back as text the model can act on. */
export async function runTool(tools: ToolSet, name: string, rawArgs: string, ctx: ToolContext, cites: Citations): Promise<string> {
  let args: unknown;
  try { args = JSON.parse(rawArgs || '{}'); } catch { return 'The arguments were not valid JSON.'; }
  const t = tools.find((x) => x.name === name);
  if (!t) return `Unknown tool ${name}.`;
  const parsed = t.input.safeParse(args ?? {});
  const out = parsed.success ? await t.run(parsed.data as Record<string, unknown>, ctx) : `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`;
  return urlsToRefs(out.length > 40_000 ? `${out.slice(0, 40_000)}\n[… cut]` : out, cites);
}
