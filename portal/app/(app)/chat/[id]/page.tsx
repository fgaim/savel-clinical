import { notFound } from 'next/navigation';
import { requireAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { activePath, chatAccess } from '@/lib/warsay/conversations';
import type { About } from '@/lib/warsay/agent';
import { ChatView, type Msg } from '@/components/chat/chat-view';
import { ChatHeader } from '@/components/chat/chat-header';

const STARTERS: Record<About['kind'], string[]> = {
  item: ['What does this post claim, and is it true?', 'Draft a short reply to it.', 'Who is behind it, and have they said this before?', 'How does it fit the wider narrative?'],
  narrative: ['Explain this narrative and where it started.', 'Who is pushing it, and how fast is it growing?', 'What is the strongest evidence against it?', 'Draft a rebuttal thread.'],
  actor: ['What does this actor say about Eritrea, and how often?', 'Which of its posts did we rebut or flag?', 'How has its stance changed recently?', 'Which narratives does it push?'],
  brief: ['Summarise this brief in five points.', 'What should I act on first?', 'Explain the main story in more depth.', 'Draft a short post for the community about it.'],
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
