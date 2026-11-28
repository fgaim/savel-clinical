import { MessagesSquare, UserPlus, X } from 'lucide-react';
import { addComment, deleteComment, assignItem, unassignItem } from '@/app/actions';
import { CommentBox, type Person } from '@/components/comment-box';
import { Markdown } from '@/components/markdown';

import { renderMentions } from '@/lib/mentions';
import { topicLabel, TOPIC_LABELS } from '@/lib/topics';
import { Avatar } from '@/components/avatar';
import { Ago } from '@/components/when';

type Author = { id: string; name: string | null; email: string; image: string | null };
export type ThreadComment = { id: string; parentId: string | null; body: string; deletedAt: Date | null; createdAt: Date; author: Author };
export type TeamMember = { id: string; name: string | null; email: string; image: string | null; expertise: string[] };

const display = (u: { name: string | null; email: string }) => u.name ?? u.email.split('@')[0];

export function toPeople(team: TeamMember[]): Person[] {
  return team.map((u) => ({ id: u.id, name: display(u), hint: u.expertise.length ? u.expertise.map(topicLabel).join(', ') : undefined }));
}

/** Threaded discussion on an item (E121): one level of replies, newest thread last. */
export function Discussion({ itemId, comments, team, me, isAdmin }: { itemId: string; comments: ThreadComment[]; team: TeamMember[]; me: string; isAdmin: boolean }) {
  const people = toPeople(team);
  const threads = comments.filter((c) => !c.parentId);
  const replies = (id: string) => comments.filter((c) => c.parentId === id);
  const live = comments.filter((c) => !c.deletedAt).length;
  return (
    <section className="panel p-4" aria-labelledby="discussion">
      <h2 id="discussion" className="flex items-center gap-2 font-semibold"><MessagesSquare className="h-4 w-4 text-primary" />Discussion{live > 0 && <span className="text-sm font-normal text-muted-foreground">{live}</span>}</h2>
      <p className="mt-1 text-sm text-muted-foreground">Talk through how to respond. Mention someone with @ to bring them in.</p>
      <div className="mt-4 space-y-4">
        {threads.map((t) => (
          <div key={t.id} className="space-y-3">
            <CommentView c={t} me={me} isAdmin={isAdmin} />
            <div className="ml-5 space-y-3 border-l border-border pl-4">
              {replies(t.id).map((r) => <CommentView key={r.id} c={r} me={me} isAdmin={isAdmin} />)}
              {!t.deletedAt && (
                <details className="group">
                  <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Reply</summary>
                  <div className="mt-2"><CommentBox action={addComment} itemId={itemId} parentId={t.id} people={people} placeholder="Write a reply…" /></div>
                </details>
              )}
            </div>
          </div>
        ))}
        <CommentBox action={addComment} itemId={itemId} people={people} />
      </div>
    </section>
  );
}

function CommentView({ c, me, isAdmin }: { c: ThreadComment; me: string; isAdmin: boolean }) {
  return (
    <article id={`c-${c.id}`} className="scroll-mt-20">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Avatar user={c.author} size={24} />
        <span className="font-medium text-foreground">{display(c.author)}</span>
        <span><Ago date={c.createdAt} /></span>
        {!c.deletedAt && (c.author.id === me || isAdmin) && (
          <form action={deleteComment} className="ml-auto"><input type="hidden" name="id" value={c.id} /><button className="hover:text-destructive">Delete</button></form>
        )}
      </div>
      <div className="mt-1 pl-8 text-sm">{c.deletedAt ? <p className="italic text-muted-foreground">Comment removed.</p> : <Markdown>{renderMentions(c.body)}</Markdown>}</div>
    </article>
  );
}

/** Which of a member's expertise fits an item: a built-in topic the item has, or their own term found in its wording. */
function fits(u: TeamMember, topics: string[], text: string): string[] {
  const t = text.toLowerCase();
  return u.expertise.filter((e) => topics.includes(e) || (!TOPIC_LABELS[e as keyof typeof TOPIC_LABELS] && e.length >= 3 && t.includes(e.toLowerCase())));
}

/**
 * Who is on this item (E122). Anyone can ask a teammate to look; people whose expertise fits
 * the item (its topics, or their own terms in its wording) are suggested first.
 */
export function People({ itemId, topics, text = '', assignees, team, me }: { itemId: string; topics: string[]; text?: string; assignees: { user: TeamMember }[]; team: TeamMember[]; me: string }) {
  const on = new Set(assignees.map((a) => a.user.id));
  const free = team.filter((u) => !on.has(u.id));
  const suggested = free.filter((u) => fits(u, topics, text).length > 0);
  const others = free.filter((u) => !suggested.includes(u));
  return (
    <section className="panel p-4 text-sm">
      <h2 className="font-semibold">Assigned handlers</h2>
      {assignees.length ? (
        <ul className="mt-2 space-y-1.5">
          {assignees.map(({ user: u }) => (
            <li key={u.id} className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2"><Avatar user={u} size={24} /><span className="truncate">{display(u)}{u.id === me && <span className="text-muted-foreground"> (you)</span>}</span></span>
              <form action={unassignItem}><input type="hidden" name="itemId" value={itemId} /><input type="hidden" name="userId" value={u.id} /><button className="text-muted-foreground hover:text-destructive" aria-label={`Remove ${display(u)}`}><X className="h-3.5 w-3.5" /></button></form>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-muted-foreground">Nobody is on this yet.</p>}
      {free.length > 0 && (
        <form action={assignItem} className="mt-3 flex gap-2">
          <input type="hidden" name="itemId" value={itemId} />
          <select className="input h-9 flex-1 py-1" name="userId" aria-label="Ask someone to look" defaultValue="" required>
            <option value="" disabled>Ask someone to look…</option>
            {!on.has(me) && <option value={me}>Me</option>}
            {suggested.length > 0 && <optgroup label="Focus areas match">{suggested.filter((u) => u.id !== me).map((u) => <option key={u.id} value={u.id}>{display(u)} · {fits(u, topics, text).map(topicLabel).join(', ')}</option>)}</optgroup>}
            {others.filter((u) => u.id !== me).length > 0 && <optgroup label="Everyone">{others.filter((u) => u.id !== me).map((u) => <option key={u.id} value={u.id}>{display(u)}</option>)}</optgroup>}
          </select>
          <button className="btn h-9" aria-label="Add"><UserPlus className="h-4 w-4" /></button>
        </form>
      )}
    </section>
  );
}
