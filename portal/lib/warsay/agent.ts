/**
 * Warsay's loop (E191), after Savel's conversation agent: stream a turn; if the model asks for
 * tools, run them and go again; the last turn's words are the answer. The answer is streamed as it
 * is written, and its refs become real links when it is finished.
 */
import { prompt } from '@/lib/prompts';
import { streamChat, type ChatTurn } from '@/lib/llm';
import { Citations } from '@/lib/citations';
import { TOOL_LABEL, runTool, toolSpecs, urlsToRefs, type Caller, type Proposal, type ToolContext } from '@/lib/warsay/tools';

const MAX_ROUNDS = 8;

export type About = { kind: 'item' | 'narrative' | 'actor' | 'brief'; id: string; label: string };
export type Step = { tool: string; label: string; detail?: string; summary?: string };
export type WarsayEvent =
  | { type: 'step'; step: Step; status: 'start' | 'done' }
  | { type: 'delta'; text: string }
  | { type: 'reset' }
  | { type: 'proposal'; proposal: Proposal };

const ABOUT_TOOL: Record<About['kind'], string> = { item: 'get_post', narrative: 'get_narrative', actor: 'get_actor', brief: 'get_brief' };
const ABOUT_WORD: Record<About['kind'], string> = { item: 'post', narrative: 'narrative', actor: 'actor', brief: 'brief' };

export function aboutLine(about: About | null): string {
  if (!about) return '';
  return `\n\nThe member opened this chat from the ${ABOUT_WORD[about.kind]} "${about.label}" (${ABOUT_WORD[about.kind]} id ${about.id}). Questions about "this" mean it: read it with ${ABOUT_TOOL[about.kind]} first.`;
}

/** What a tool call was about, for the step the reader sees ("Searched posts · Assab"). */
function detail(args: string): string | undefined {
  try {
    const a = JSON.parse(args || '{}') as Record<string, unknown>;
    const v = a.query ?? a.subject ?? a.id ?? a.key ?? a.post_id ?? a.url;
    return typeof v === 'string' ? v.slice(0, 80) : undefined;
  } catch {
    return undefined;
  }
}

function summary(result: string): string {
  const posts = result.match(/^- \[/gm)?.length ?? 0;
  if (posts) return `${posts} found`;
  const first = result.split('\n').find((l) => l.trim()) ?? '';
  return first.replace(/^#+\s*/, '').slice(0, 80);
}

const BARE_URL = /(?<!\]\()https?:\/\/[^\s<>)\]]+/g;

/** The finished answer: refs as links, and no URL the model wrote itself. */
export function finishAnswer(text: string, cites: Citations): string {
  const { markdown } = cites.resolve(text);
  return markdown.replace(BARE_URL, (u) => (cites.has(u.replace(/[.,;:]+$/, '')) ? u : '')).replace(/[ \t]{2,}/g, ' ').trim();
}

export async function runWarsay(opts: {
  caller: Caller;
  about: About | null;
  history: { role: 'USER' | 'ASSISTANT'; content: string }[];
  cites: Citations;
  emit: (e: WarsayEvent) => void;
  signal?: AbortSignal;
}): Promise<{ content: string; steps: Step[]; proposals: Proposal[]; model: string }> {
  const { caller, cites, emit } = opts;
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const system = await prompt('chat.system', { name: caller.name?.split(' ')[0] || 'a member', today, about: aboutLine(opts.about) });
  // The model sees refs, never URLs: links in earlier answers and URLs the member pasted become refs.
  const messages: ChatTurn[] = [
    { role: 'system', content: system },
    ...opts.history.map((m) => (m.role === 'USER' ? { role: 'user' as const, content: urlsToRefs(m.content, cites) } : { role: 'assistant' as const, content: cites.toRefs(m.content) })),
  ];
  const ctx: ToolContext = { caller, proposals: [] };
  const steps: Step[] = [];
  const tools = toolSpecs();
  let model = '';
  let answer = '';
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const last = round === MAX_ROUNDS - 1;
    if (round === MAX_ROUNDS - 2) messages.push({ role: 'system', content: 'You are close to the limit of lookups for this answer: answer now with what you have, and say what you could not find.' });
    const r = await streamChat(messages, last ? [] : tools, { agent: 'chat', onDelta: (text) => emit({ type: 'delta', text }), signal: opts.signal });
    model = r.model;
    if (!r.toolCalls.length) { answer = r.content; break; }
    // Words written before a tool call ("Let me look that up") are not the answer.
    if (r.content) emit({ type: 'reset' });
    messages.push({ role: 'assistant', content: r.content || null, tool_calls: r.toolCalls });
    for (const call of r.toolCalls) {
      const step: Step = { tool: call.function.name, label: TOOL_LABEL[call.function.name] ?? call.function.name, detail: detail(call.function.arguments) };
      emit({ type: 'step', step, status: 'start' });
      const before = ctx.proposals.length;
      const result = await runTool(call.function.name, call.function.arguments, ctx, cites).catch((e: Error) => `The tool failed: ${e.message}`);
      step.summary = call.function.name === 'propose_action' ? undefined : summary(result);
      steps.push(step);
      emit({ type: 'step', step, status: 'done' });
      for (const p of ctx.proposals.slice(before)) emit({ type: 'proposal', proposal: p });
      messages.push({ role: 'tool', content: result, tool_call_id: call.id });
    }
  }
  if (!answer.trim()) {
    emit({ type: 'reset' });
    messages.push({ role: 'system', content: 'Answer the member now, in words, from what you found.' });
    answer = (await streamChat(messages, [], { agent: 'chat', onDelta: (text) => emit({ type: 'delta', text }), signal: opts.signal })).content;
  }
  return { content: finishAnswer(answer, cites), steps, proposals: ctx.proposals, model };
}
