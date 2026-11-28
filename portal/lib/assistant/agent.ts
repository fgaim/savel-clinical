/**
 * The assistant's loop (erena Warsay E191, after Savel's conversation agent): stream a turn; if the
 * model asks for tools, run them and go again; the last turn's words are the answer. The answer is
 * streamed as it is written, and its refs become real links when it is finished. Generic: the
 * prompt key and the tools come from the caller.
 */
import { versionedPrompt } from '@/lib/prompts';
import { streamChat, type ChatTurn } from '@/lib/llm';
import { Citations } from '@/lib/citations';
import { runTool, toolSpecs, urlsToRefs, type Caller, type ToolSet } from '@/lib/assistant/tools';

const MAX_ROUNDS = 8;

export type About = { kind: 'patient' | 'flag'; id: string; label: string };
export type Step = { tool: string; label: string; detail?: string; summary?: string };
export type AssistantEvent = { type: 'step'; step: Step; status: 'start' | 'done' } | { type: 'delta'; text: string } | { type: 'reset' };

export function aboutLine(about: About | null): string {
  if (!about) return '';
  return about.kind === 'patient'
    ? `\n\nThe clinician opened this chat from the record of patient ${about.label} (patient id ${about.id}). Questions about "this patient" or "the patient" mean them: read their record with the patient tools first.`
    : `\n\nThe clinician opened this chat from flag "${about.label}" (flag id ${about.id}). Questions about "this flag" mean it: read it with get_flag first.`;
}

function detail(args: string): string | undefined {
  try {
    const a = JSON.parse(args || '{}') as Record<string, unknown>;
    const v = a.query ?? a.patient_id ?? a.flag_id ?? a.code ?? a.id;
    return typeof v === 'string' ? v.slice(0, 80) : undefined;
  } catch {
    return undefined;
  }
}

function summary(result: string): string {
  const rows = result.match(/^- /gm)?.length ?? 0;
  if (rows) return `${rows} found`;
  const first = result.split('\n').find((l) => l.trim()) ?? '';
  return first.replace(/^#+\s*/, '').slice(0, 80);
}

const BARE_URL = /(?<!\]\()https?:\/\/[^\s<>)\]]+/g;

/** The finished answer: refs as links, and no URL the model wrote itself. */
const GENERIC = /^(record|source|sources|here|link|data|note|flag|ref|this|see)$/i;

export function finishAnswer(text: string, cites: Citations): string {
  // A citation labelled with a generic word ("record") shows the source's own label instead.
  const known = new Set(cites.entries().map((e) => e.ref));
  const labelled = text.replace(/\[([^\]]+)\]\((R\d+)\)/g, (m, anchor: string, ref: string) => (GENERIC.test(anchor.trim()) && known.has(ref) ? `[${ref}](${ref})` : m));
  const { markdown } = cites.resolve(labelled);
  return markdown.replace(BARE_URL, (u) => (cites.has(u.replace(/[.,;:]+$/, '')) ? u : '')).replace(/[ \t]{2,}/g, ' ').trim();
}

export async function runAssistant(opts: {
  caller: Caller;
  about: About | null;
  history: { role: 'USER' | 'ASSISTANT'; content: string }[];
  cites: Citations;
  tools: ToolSet;
  promptKey: string;
  emit: (e: AssistantEvent) => void;
  signal?: AbortSignal;
}): Promise<{ content: string; steps: Step[]; model: string; promptVersion: string }> {
  const { caller, cites, emit, tools } = opts;
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const sys = await versionedPrompt(opts.promptKey, { name: caller.name?.split(' ').slice(0, 2).join(' ') || 'a clinician', today, about: aboutLine(opts.about) });
  const meta = { promptKey: sys.key, promptVersion: sys.version, subjectRef: opts.about ? `${opts.about.kind}:${opts.about.id}` : undefined };
  const messages: ChatTurn[] = [
    { role: 'system', content: sys.text },
    ...opts.history.map((m) => (m.role === 'USER' ? { role: 'user' as const, content: urlsToRefs(m.content, cites) } : { role: 'assistant' as const, content: cites.toRefs(m.content) })),
  ];
  const ctx = { caller, about: opts.about };
  const steps: Step[] = [];
  const specs = toolSpecs(tools);
  let model = '';
  let answer = '';
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const last = round === MAX_ROUNDS - 1;
    if (round === MAX_ROUNDS - 2) messages.push({ role: 'system', content: 'You are close to the limit of lookups for this answer: answer now with what you have, and say what you could not find.' });
    const r = await streamChat(messages, last ? [] : specs, { agent: 'assistant', onDelta: (text) => emit({ type: 'delta', text }), signal: opts.signal, meta });
    model = r.model;
    if (!r.toolCalls.length) { answer = r.content; break; }
    if (r.content) emit({ type: 'reset' });
    messages.push({ role: 'assistant', content: r.content || null, tool_calls: r.toolCalls });
    for (const call of r.toolCalls) {
      const step: Step = { tool: call.function.name, label: tools.find((t) => t.name === call.function.name)?.label ?? call.function.name, detail: detail(call.function.arguments) };
      emit({ type: 'step', step, status: 'start' });
      const result = await runTool(tools, call.function.name, call.function.arguments, ctx, cites).catch((e: Error) => `The tool failed: ${e.message}`);
      step.summary = summary(result);
      steps.push(step);
      emit({ type: 'step', step, status: 'done' });
      messages.push({ role: 'tool', content: result, tool_call_id: call.id });
    }
  }
  if (!answer.trim()) {
    emit({ type: 'reset' });
    messages.push({ role: 'system', content: 'Answer the clinician now, in words, from what you found.' });
    answer = (await streamChat(messages, [], { agent: 'assistant', onDelta: (text) => emit({ type: 'delta', text }), signal: opts.signal, meta })).content;
  }
  return { content: finishAnswer(answer, cites), steps, model, promptVersion: sys.version };
}
