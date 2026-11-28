import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { prisma } from '@/lib/prisma';
import { Citations } from '@/lib/citations';
import { LLMUnavailable } from '@/lib/llm';
import { createLogger } from '@/lib/logger';
import { runAssistant, type About, type AssistantEvent } from '@/lib/assistant/agent';
import { chatEnabled, messagesLeftToday, pathTo } from '@/lib/assistant/conversations';
import { CLINICAL_TOOLS } from '@/clinical/assistant/tools';
import '@/clinical/prompts';

const log = createLogger('assistant');

/**
 * Ask the assistant (erena Warsay E191). Saves the message, then streams the assistant's work as
 * server-sent events: `user` (the saved message), `step`, `delta`, `reset`, then `done` with the saved
 * answer, or `error`. `edit` asks again with new words (a new branch); `regenerate` asks the same
 * question again (a new answer beside the old one).
 */
const Body = z.union([
  z.object({ content: z.string().trim().min(1).max(20_000), parentId: z.string().max(40).nullable().optional() }),
  z.object({ content: z.string().trim().min(1).max(20_000), edit: z.string().max(40) }),
  z.object({ regenerate: z.string().max(40) }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  if (!(await chatEnabled())) return apiError(403, 'Chat is turned off.');
  const { id } = await params;
  const conv = await prisma.chatConversation.findUnique({ where: { id }, include: { messages: { select: { id: true, parentId: true, role: true, content: true, createdAt: true } } } });
  if (!conv || conv.userId !== user.id) return apiError(404, 'chat not found');
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid message');
  const b = parsed.data;

  // The question this answer is for: a new message, a new version of one, or the same one again.
  let question: { id: string; content: string };
  if ('regenerate' in b) {
    const answer = conv.messages.find((m) => m.id === b.regenerate && m.role === 'ASSISTANT');
    const q = answer?.parentId ? conv.messages.find((m) => m.id === answer.parentId) : null;
    if (!q) return apiError(404, 'message not found');
    question = q;
  } else {
    if ((await messagesLeftToday(user)) <= 0) return apiError(429, "You have reached today's limit of messages to the assistant. It resets at midnight UTC.");
    const parentId = 'edit' in b ? (conv.messages.find((m) => m.id === b.edit && m.role === 'USER')?.parentId ?? null) : (b.parentId ?? null);
    if ('edit' in b && !conv.messages.some((m) => m.id === b.edit)) return apiError(404, 'message not found');
    if (parentId && !conv.messages.some((m) => m.id === parentId)) return apiError(400, 'unknown parent');
    question = await prisma.chatMessage.create({ data: { conversationId: id, parentId, role: 'USER', content: b.content }, select: { id: true, content: true } });
  }
  const history = await prisma.chatMessage.findMany({ where: { conversationId: id }, select: { id: true, parentId: true, role: true, content: true, createdAt: true } });
  const thread = pathTo(history, question.id).map((m) => ({ role: m.role, content: m.content }));
  const cites = Citations.from((conv.refs as { ref: string; url: string; label: string }[]) ?? []);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        try { controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); } catch { /* the reader left */ }
      };
      send('user', { id: question.id, content: question.content });
      try {
        const out = await runAssistant({
          caller: { id: user.id, name: user.name, role: user.role },
          about: (conv.about as About | null) ?? null,
          history: thread,
          cites,
          tools: CLINICAL_TOOLS,
          promptKey: 'clinical.assistant',
          emit: (e: AssistantEvent) => send(e.type, e),
          signal: req.signal,
        });
        const saved = await prisma.chatMessage.create({
          data: { conversationId: id, parentId: question.id, role: 'ASSISTANT', content: out.content, model: out.model, steps: out.steps as unknown as Prisma.InputJsonValue },
        });
        const first = !conv.messages.some((m) => m.role === 'USER' && m.id !== question.id);
        await prisma.chatConversation.update({
          where: { id },
          data: { refs: cites.entries() as unknown as Prisma.InputJsonValue, ...(first && conv.title === 'New chat' ? { title: titleFrom(question.content) } : {}) },
        });
        send('done', { message: { id: saved.id, parentId: saved.parentId, role: 'ASSISTANT', content: saved.content, steps: out.steps, model: out.model, createdAt: saved.createdAt } });
      } catch (e) {
        if (req.signal.aborted) { controller.close(); return; }
        log.warn({ err: (e as Error).message, conversation: id }, 'assistant failed');
        send('error', { error: e instanceof LLMUnavailable ? 'The assistant is unavailable right now (the AI service or this month\'s budget). Try again later.' : 'Something went wrong. Try again.' });
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
}

/** A first question as a title: its first line, cut at a word. */
function titleFrom(text: string): string {
  const line = text.split('\n').find((l) => l.trim())?.trim() ?? 'New chat';
  return line.length <= 70 ? line : `${line.slice(0, 70).replace(/\s+\S*$/, '')}…`;
}
