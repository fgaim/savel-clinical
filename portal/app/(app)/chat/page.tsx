import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { startChat } from '@/app/(app)/chat/actions';
import { ChatHistory } from '@/components/chat/chat-history';
import { WarsayMark } from '@/components/chat/warsay-mark';
import { SubmitButton } from '@/components/submit-button';

const STARTERS = [
  'What needs answering today?',
  'Which narratives are gaining ground this week, and who is pushing them?',
  'Summarise the latest brief in five points.',
  'Find false claims about Assab from the past week and how we have answered them.',
];

/** Start a chat with Warsay (E191). */
export default async function ChatHome() {
  const user = await requireAuth();
  const chats = await prisma.chatConversation.findMany({ where: { userId: user.id }, select: { id: true, title: true, updatedAt: true, sharedAt: true }, orderBy: { updatedAt: 'desc' }, take: 30 });
  const first = user.name?.split(' ')[0];
  return (
    <div className="h-full overflow-y-auto py-6 [scrollbar-width:none] sm:py-12">
      <div className="text-center">
        <WarsayMark className="mx-auto h-14 w-14" />
        <h1 className="mt-4 text-2xl font-bold tracking-tight">{first ? `Selam ${first}, ` : ''}how can Warsay help?</h1>
        <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">Warsay answers from erena&apos;s posts, narratives, actors, briefs and knowledge base, searches the web when it needs to, and drafts responses with you. It cites its sources and never acts without your click.</p>
      </div>
      <form action={startChat} className="mt-8 rounded-2xl border border-border bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/50">
        <textarea name="ask" required rows={3} placeholder="Ask about posts, narratives, actors, etc…" aria-label="Message Warsay" className="w-full resize-none bg-transparent px-2 py-2 text-sm outline-none" />
        <div className="flex justify-end"><SubmitButton className="btn btn-primary h-9" pendingText="Starting…">Ask Warsay</SubmitButton></div>
      </form>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {STARTERS.map((s) => (
          <form key={s} action={startChat}>
            <input type="hidden" name="ask" value={s} />
            <button className="h-full w-full rounded-lg border border-border bg-card p-3 text-left text-sm hover:bg-muted">{s}</button>
          </form>
        ))}
      </div>
      {chats.length > 0 && (
        <div className="mt-10 lg:hidden">
          <ChatHistory chats={chats.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString(), shared: !!c.sharedAt }))} />
        </div>
      )}
    </div>
  );
}
