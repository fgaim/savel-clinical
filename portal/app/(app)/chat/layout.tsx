import { notFound } from 'next/navigation';
import { requireAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { chatEnabled } from '@/lib/assistant/conversations';
import { ChatHistory } from '@/components/chat/chat-history';

export const metadata = { title: 'Assistant' };

/**
 * The assistant (erena Warsay E191): the clinician's chats beside the open one on wide screens. The area is exactly the
 * window's height, so only the conversation scrolls and the composer stays put (as in Savel's chat).
 * Heights: main has 1.5rem of padding above and below; narrow screens add the 3.5rem top bar.
 */
export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth();
  if (!(await chatEnabled())) notFound();
  const chats = await prisma.chatConversation.findMany({ where: { userId: user.id }, select: { id: true, title: true, updatedAt: true, sharedAt: true }, orderBy: { updatedAt: 'desc' }, take: 100 });
  return (
    <div className="-my-6 flex h-[calc(100dvh-3.5rem)] gap-8 md:h-dvh">
      <aside className="hidden w-60 shrink-0 overflow-y-auto py-6 [scrollbar-width:thin] lg:block">
        <ChatHistory chats={chats.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString(), shared: !!c.sharedAt }))} now={Date.now()} />
      </aside>
      <div className="flex min-h-0 min-w-0 max-w-4xl flex-1 flex-col">{children}</div>
    </div>
  );
}
