'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Plus, Users } from 'lucide-react';

/** The member's chats, newest first, grouped by when they were last used. */
export function ChatHistory({ chats }: { chats: { id: string; title: string; updatedAt: string; shared: boolean }[] }) {
  const path = usePathname();
  const now = Date.now();
  const groups: [string, typeof chats][] = [['Today', []], ['This week', []], ['Earlier', []]];
  for (const c of chats) {
    const age = now - new Date(c.updatedAt).getTime();
    groups[age < 86_400_000 ? 0 : age < 7 * 86_400_000 ? 1 : 2][1].push(c);
  }
  return (
    <nav aria-label="Your chats" className="space-y-4 text-sm">
      <Link href="/chat" className="btn w-full justify-start"><Plus className="h-4 w-4" />New chat</Link>
      {!chats.length && <p className="px-2 text-xs text-muted-foreground">Your chats appear here.</p>}
      {groups.filter(([, list]) => list.length).map(([label, list]) => (
        <div key={label}>
          <p className="mb-1 px-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{label}</p>
          <ul className="space-y-0.5">
            {list.map((c) => (
              <li key={c.id}>
                <Link href={`/chat/${c.id}`} aria-current={path === `/chat/${c.id}` ? 'page' : undefined} className={`flex items-center gap-1.5 truncate rounded-md px-2 py-1.5 hover:bg-muted ${path === `/chat/${c.id}` ? 'bg-muted font-medium' : 'text-foreground/80'}`} title={c.title}>
                  <span className="truncate">{c.title}</span>
                  {c.shared && <Users className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Shared" />}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
