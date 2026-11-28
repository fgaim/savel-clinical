import { MessagesSquare, UserPlus, X } from 'lucide-react';
import { addComment, deleteComment, assignFlag, unassignFlag } from '@/clinical/actions';
import { CommentBox, type Person } from '@/components/comment-box';
import { Markdown } from '@/components/markdown';

import { renderMentions } from '@/lib/mentions';
import { Avatar } from '@/components/avatar';
import { Ago } from '@/components/when';

type Author = { id: string; name: string | null; email: string; image: string | null };
export type ThreadComment = { id: string; parentId: string | null; body: string; deletedAt: Date | null; createdAt: Date; author: Author };
export type TeamMember = { id: string; name: string | null; email: string; image: string | null; title: string | null; role: string };

const display = (u: { name: string | null; email: string }) => u.name ?? u.email.split('@')[0];

export function toPeople(team: TeamMember[]): Person[] {
  return team.map((u) => ({ id: u.id, name: display(u), hint: u.title ?? undefined }));
}

/** Threaded discussion on a flag (erena E121): one level of replies, newest thread last. */
export function Discussion({ flagId, comments, team, me, isAdmin }: { flagId: string; comments: ThreadComment[]; team: TeamMember[]; me: string; isAdmin: boolean }) {
  const people = toPeople(team);
  const threads = comments.filter((c) => !c.parentId);
  const replies = (id: string) => comments.filter((c) => c.parentId === id);
  const live = comments.filter((c) => !c.deletedAt).length;
  return (
    <section className="panel p-4" aria-labelledby="discussion">
      <h2 id="discussion" className="flex items-center gap-2 font-semibold"><MessagesSquare className="h-4 w-4 text-primary" />Discussion{live > 0 && <span className="text-sm font-normal text-muted-foreground">{live}</span>}</h2>
      <p className="mt-1 text-sm text-muted-foreground">Discuss the flag with the care team. Mention someone with @ to bring them in. Comments are part of the audit trail.</p>
      <div className="mt-4 space-y-4">
        {threads.map((t) => (
          <div key={t.id} className="space-y-3">
            <CommentView c={t} me={me} isAdmin={isAdmin} />
            <div className="ml-5 space-y-3 border-l border-border pl-4">
              {replies(t.id).map((r) => <CommentView key={r.id} c={r} me={me} isAdmin={isAdmin} />)}
              {!t.deletedAt && (
                <details className="group">
                  <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Reply</summary>
                  <div className="mt-2"><CommentBox action={addComment} flagId={flagId} parentId={t.id} people={people} placeholder="Write a reply…" /></div>
                </details>
              )}
            </div>
          </div>
        ))}
        <CommentBox action={addComment} flagId={flagId} people={people} />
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

/**
 * Who is on this flag (erena E122). Anyone can ask a colleague to look; for monitoring flags
 * (safety labs, data gaps) specialist nurses are suggested first, for treatment flags clinicians.
 */
export function People({ flagId, prefer, assignees, team, me }: { flagId: string; prefer: 'NURSE' | 'CLINICIAN'; assignees: { user: TeamMember }[]; team: TeamMember[]; me: string }) {
  const on = new Set(assignees.map((a) => a.user.id));
  const free = team.filter((u) => !on.has(u.id));
  const suggested = free.filter((u) => (prefer === 'NURSE' ? u.role === 'NURSE' : u.role !== 'NURSE'));
  const others = free.filter((u) => !suggested.includes(u));
  return (
    <section className="panel p-4 text-sm">
      <h2 className="font-semibold">Assigned</h2>
      {assignees.length ? (
        <ul className="mt-2 space-y-1.5">
          {assignees.map(({ user: u }) => (
            <li key={u.id} className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2"><Avatar user={u} size={24} /><span className="min-w-0 truncate">{display(u)}{u.id === me && <span className="text-muted-foreground"> (you)</span>}{u.title && <span className="block truncate text-xs text-muted-foreground">{u.title}</span>}</span></span>
              <form action={unassignFlag}><input type="hidden" name="flagId" value={flagId} /><input type="hidden" name="userId" value={u.id} /><button className="text-muted-foreground hover:text-destructive" aria-label={`Remove ${display(u)}`}><X className="h-3.5 w-3.5" /></button></form>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-muted-foreground">Nobody is on this yet.</p>}
      {free.length > 0 && (
        <form action={assignFlag} className="mt-3 flex gap-2">
          <input type="hidden" name="flagId" value={flagId} />
          <select className="input h-9 flex-1 py-1" name="userId" aria-label="Ask someone to look" defaultValue="" required>
            <option value="" disabled>Ask someone to look…</option>
            {!on.has(me) && <option value={me}>Me</option>}
            {suggested.filter((u) => u.id !== me).length > 0 && <optgroup label={prefer === 'NURSE' ? 'Specialist nurses' : 'Clinicians'}>{suggested.filter((u) => u.id !== me).map((u) => <option key={u.id} value={u.id}>{display(u)}{u.title ? ` · ${u.title}` : ''}</option>)}</optgroup>}
            {others.filter((u) => u.id !== me).length > 0 && <optgroup label="Care team">{others.filter((u) => u.id !== me).map((u) => <option key={u.id} value={u.id}>{display(u)}{u.title ? ` · ${u.title}` : ''}</option>)}</optgroup>}
          </select>
          <button className="btn h-9" aria-label="Add"><UserPlus className="h-4 w-4" /></button>
        </form>
      )}
    </section>
  );
}
