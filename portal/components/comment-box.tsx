'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { mentionToken } from '@/lib/mentions';

export type Person = { id: string; name: string; hint?: string };

/**
 * Comment box with @mentions (E122). Type "@" and a few letters to pick a teammate; the box
 * shows "@Name" and the submitted body carries a token tied to their id, so they are notified.
 */
export function CommentBox({ action, itemId, parentId, people, placeholder, autoFocus }: {
  action: (fd: FormData) => Promise<void>;
  itemId: string;
  parentId?: string;
  people: Person[];
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<Person[]>([]);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const area = useRef<HTMLTextAreaElement>(null);

  const matches = query === null ? [] : people.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())).slice(0, 6);

  function track(value: string, caret: number) {
    setText(value);
    const m = /(^|\s)@([^\s@]{0,30})$/.exec(value.slice(0, caret));
    setQuery(m ? m[2] : null);
    setActive(0);
  }

  function pick(p: Person) {
    const el = area.current;
    if (!el) return;
    const caret = el.selectionStart;
    const before = text.slice(0, caret).replace(/@([^\s@]{0,30})$/, `@${p.name} `);
    const next = before + text.slice(caret);
    setText(next);
    setPicked((xs) => (xs.some((x) => x.id === p.id) ? xs : [...xs, p]));
    setQuery(null);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(before.length, before.length); });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!matches.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % matches.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + matches.length) % matches.length); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[active]); }
    else if (e.key === 'Escape') setQuery(null);
  }

  /** "@Name" for each person picked becomes their mention token (longest names first). */
  function withTokens(): string {
    let body = text;
    for (const p of [...picked].sort((a, b) => b.name.length - a.name.length)) body = body.split(`@${p.name}`).join(mentionToken(p.name, p.id));
    return body;
  }

  return (
    <form
      action={(fd) => {
        fd.set('body', withTokens());
        startTransition(async () => {
          await action(fd);
          setText('');
          setPicked([]);
          router.refresh();
        });
      }}
      className="space-y-2"
    >
      <input type="hidden" name="itemId" value={itemId} />
      {parentId && <input type="hidden" name="parentId" value={parentId} />}
      <div className="relative">
        <textarea
          ref={area}
          className="input min-h-20"
          rows={3}
          value={text}
          autoFocus={autoFocus}
          disabled={pending}
          placeholder={placeholder ?? 'Write a comment. Type @ to mention someone.'}
          aria-label="Comment"
          onChange={(e) => track(e.target.value, e.target.selectionStart)}
          onKeyDown={onKeyDown}
          onBlur={() => setTimeout(() => setQuery(null), 150)}
          maxLength={5000}
          required
        />
        {matches.length > 0 && (
          <ul role="listbox" className="absolute left-2 z-20 mt-1 w-64 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
            {matches.map((p, i) => (
              <li key={p.id} role="option" aria-selected={i === active}>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(p); }} className={`flex w-full flex-col px-3 py-2 text-left text-sm ${i === active ? 'bg-muted' : ''}`}>
                  <span className="font-medium">{p.name}</span>
                  {p.hint && <span className="truncate text-xs text-muted-foreground">{p.hint}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Markdown works. People you mention are notified.</span>
        <button className="btn btn-primary h-8" disabled={pending || !text.trim()}>
          {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {pending ? 'Posting…' : parentId ? 'Reply' : 'Comment'}
        </button>
      </div>
    </form>
  );
}
