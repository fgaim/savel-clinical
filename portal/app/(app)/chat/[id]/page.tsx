import { notFound } from 'next/navigation';
import { requireAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { activePath, chatAccess } from '@/lib/assistant/conversations';
import type { About } from '@/lib/assistant/agent';
import { ChatView, type Msg } from '@/components/chat/chat-view';
import { ChatHeader } from '@/components/chat/chat-header';

const STARTERS: Record<About['kind'], string[]> = {
  patient: ['Summarise how this patient has done over the last year.', 'Why is this patient flagged, and what does the guideline say?', 'When were safety labs last checked, and what is due?', 'Has this patient had a flare after a dose reduction before?'],
  flag: ['Explain this flag and the data behind it.', 'What does the cited guideline recommend reviewing?', 'Has this patient had this flag before?', 'What changed since the last visit?'],
};

export default async function ChatPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ask?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requireAuth(), params, searchParams]);
  const access = await chatAccess(user.id, id);
  if (!access) notFound();
  const c = await prisma.chatConversation.findUniqueOrThrow({
    where: { id },
    include: { user: { select: { name: true, email: true } }, messages: { select: { id: true, parentId: true, role: true, content: true, steps: true, proposals: true, model: true, createdAt: true } } },
  });
  const thread: Msg[] = activePath(c.messages).map((m) => ({ ...m, steps: m.steps as Msg['steps'], proposals: m.proposals as Msg['proposals'], createdAt: m.createdAt.toISOString() }));
  const about = c.about as About | null;
  const owner = access === 'owner';
  return (
    <>
      <ChatHeader key={c.title} id={c.id} title={c.title} owner={owner} shared={!!c.sharedAt} sharedBy={owner ? null : (c.user.name || c.user.email)} about={about} />
      <ChatView key={c.id} conversationId={c.id} initial={thread} readOnly={!owner} starters={about ? STARTERS[about.kind] : undefined} ask={owner ? sp.ask : undefined} title={c.title} />
    </>
  );
}
