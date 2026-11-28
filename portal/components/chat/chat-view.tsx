'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Copy, Loader2, Pencil, RefreshCw, Send, Square, X } from 'lucide-react';
import { Markdown } from '@/components/markdown';
import { ListenButton } from '@/components/listen-button';
import { copyText } from '@/components/copy-button';
import { WarsayMark } from '@/components/chat/warsay-mark';

/**
 * A Warsay conversation (E191), laid out as Savel's chat: the messages scroll between a fixed header
 * and a fixed composer. While Warsay works, the tools it uses show beneath its mark; once the answer
 * is in they fold away (its mark shows them again). Actions on a message are icons, shown on hover.
 */
export type Step = { tool: string; label: string; detail?: string; summary?: string };
export type Proposal = { id: string; kind: string; postId: string; label: string; done?: { at: string; result: string } };
export type Msg = { id: string; parentId: string | null; role: 'USER' | 'ASSISTANT'; content: string; steps?: Step[] | null; proposals?: Proposal[] | null; model?: string | null; createdAt: string };

const STARTERS_GENERIC = [
  'What needs answering today?',
  'Which narratives are gaining ground this week, and who is pushing them?',
  'Summarise the latest brief in five points.',
  'Find false claims about Assab from the past week and how we have answered them.',
];

/** While a reply streams, its refs are not links yet: show the words only. */
const liveText = (md: string) => md.replace(/\[([^\]]+)\]\((R\d+)\)/g, '$1').replace(/\s?\((R\d+(?:,\s*R\d+)*)\)/g, '').replace(/\[R\d+(?:,\s*R\d+)*\]/g, '');

const ICON_BTN = 'rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';
const HOVER_ROW = 'opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100';

function ago(iso: string): string | null {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  const min = Math.floor((Date.now() - t) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  if (min < 1440) return `${Math.floor(min / 60)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function ChatView({ conversationId, initial, readOnly, starters, ask, title }: { conversationId: string; initial: Msg[]; readOnly: boolean; starters?: string[]; ask?: string; title: string }) {
  const router = useRouter();
  const [messages, setMessages] = useState<Msg[]>(initial);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<(Step & { running: boolean })[]>([]);
  const [live, setLive] = useState('');
  const [liveProposals, setLiveProposals] = useState<Proposal[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const asked = useRef(false);

  // A chat started with its first question ("Ask Warsay" or the start page) asks it once on arrival.
  useEffect(() => {
    if (!ask || asked.current || readOnly) return;
    asked.current = true;
    router.replace(`/chat/${conversationId}`, { scroll: false });
    void send({ content: ask, parentId: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow the answer as it grows, unless the reader scrolled up to read something earlier.
  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages, live, steps, liveProposals]);

  async function send(body: { content: string; parentId: string | null } | { content: string; edit: string } | { regenerate: string }) {
    if (busy) return;
    setBusy(true); setError(null); setSteps([]); setLive(''); setLiveProposals([]);
    pinned.current = true;
    let base = messages;
    if ('edit' in body) base = messages.slice(0, messages.findIndex((m) => m.id === body.edit));
    if ('regenerate' in body) base = messages.slice(0, messages.findIndex((m) => m.id === body.regenerate));
    const temp: Msg | null = 'content' in body ? { id: `temp-${Date.now()}`, parentId: base.at(-1)?.id ?? null, role: 'USER', content: body.content, createdAt: new Date().toISOString() } : null;
    setMessages(temp ? [...base, temp] : base);
    const ctrl = new AbortController();
    abort.current = ctrl;
    let text = '';
    try {
      const res = await fetch(`/api/chat/${conversationId}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
      if (!res.ok || !res.body) {
        const e = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(e.error ?? 'Warsay could not answer.');
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const events = buf.split('\n\n');
        buf = events.pop() ?? '';
        for (const ev of events) {
          const name = ev.match(/^event: (.+)$/m)?.[1];
          const data = ev.match(/^data: (.+)$/m)?.[1];
          if (!name || !data) continue;
          const d = JSON.parse(data);
          if (name === 'user' && temp) setMessages((m) => m.map((x) => (x.id === temp.id ? { ...x, id: d.id } : x)));
          else if (name === 'step') setSteps((s) => (d.status === 'start' ? [...s, { ...d.step, running: true }] : s.map((x, i) => (i === s.length - 1 ? { ...d.step, running: false } : x))));
          else if (name === 'delta') { text += d.text; setLive(text); }
          else if (name === 'reset') { text = ''; setLive(''); }
          else if (name === 'proposal') setLiveProposals((p) => [...p, d.proposal]);
          else if (name === 'done') { setMessages((m) => [...m, d.message]); router.refresh(); }
          else if (name === 'error') setError(d.error);
        }
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      else if (text) setMessages((m) => [...m, { id: `stopped-${Date.now()}`, parentId: null, role: 'ASSISTANT', content: `${liveText(text)}\n\n*Stopped.*`, createdAt: new Date().toISOString() }]);
    } finally {
      setBusy(false); setLive(''); setSteps([]); setLiveProposals([]);
      abort.current = null;
    }
  }

  const lastAnswer = [...messages].reverse().find((m) => m.role === 'ASSISTANT');

  return (
    <>
      <div
        ref={scroller}
        onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {messages.length === 0 && !busy && (
          <div className="flex h-full flex-col items-center justify-center py-10 text-center">
            <WarsayMark className="h-12 w-12" />
            <h2 className="mt-3 text-lg font-semibold">Ask Warsay</h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">Answers from erena&apos;s posts, narratives, actors, briefs and knowledge base, with the web when needed. It drafts with you and cites its sources.</p>
            {!readOnly && (
              <div className="mt-6 grid w-full max-w-2xl gap-2 sm:grid-cols-2">
                {(starters?.length ? starters : STARTERS_GENERIC).map((s) => (
                  <button key={s} type="button" onClick={() => send({ content: s, parentId: null })} className="rounded-xl border border-border/60 bg-card px-4 py-3 text-left text-sm transition-colors hover:border-primary/40 hover:bg-muted/50">{s}</button>
                ))}
              </div>
            )}
          </div>
        )}
        {messages.map((m) =>
          m.role === 'USER'
            ? <UserMessage key={m.id} m={m} disabled={readOnly || busy} onEdit={(content) => send({ content, edit: m.id })} />
            : <AnswerMessage key={m.id} m={m} title={title} canRegenerate={!readOnly && !busy && m.id === lastAnswer?.id} onRegenerate={() => send({ regenerate: m.id })} />,
        )}
        {busy && (
          <div className="flex gap-3 py-2">
            <WarsayMark className="mt-0.5 h-5 w-5 shrink-0 animate-pulse" />
            <div className="min-w-0 flex-1">
              <Working steps={steps} writing={!!live} />
              {live && <div className="text-[15px]"><Markdown>{liveText(live)}</Markdown></div>}
              {liveProposals.map((p) => <ProposalCard key={p.id} p={p} messageId={null} />)}
            </div>
          </div>
        )}
        {error && <p role="alert" className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      </div>
      {!readOnly && <Composer busy={busy} onSend={(t) => send({ content: t, parentId: messages.at(-1)?.id ?? null })} onStop={() => abort.current?.abort()} />}
    </>
  );
}

/** The message box, as Savel's: a card that grows with the text, Enter to send, Shift+Enter for a new line. */
function Composer({ busy, onSend, onStop }: { busy: boolean; onSend: (text: string) => void; onStop: () => void }) {
  const [text, setText] = useState('');
  const submit = () => { const t = text.trim(); if (!t || busy) return; setText(''); onSend(t); };
  return (
    <div className="shrink-0 border-t border-border/40 pt-4">
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex items-end gap-2 rounded-2xl border border-border/50 bg-card p-2 shadow-lg transition-all focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
          rows={1}
          autoFocus
          placeholder="Ask Warsay anything about Eritrea…"
          aria-label="Message Warsay"
          className="max-h-48 min-h-[44px] flex-1 resize-none bg-transparent px-3 py-2.5 text-[15px] outline-none [field-sizing:content] [scrollbar-width:none]"
        />
        {busy ? (
          <button type="button" onClick={onStop} className="mr-0.5 mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive transition-colors hover:bg-destructive/20" aria-label="Stop" title="Stop"><Square className="h-4 w-4" /></button>
        ) : (
          <button type="submit" disabled={!text.trim()} className="mr-0.5 mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-all hover:bg-primary/90 disabled:scale-90 disabled:opacity-0" aria-label="Send" title="Send"><Send className="h-4 w-4" /></button>
        )}
      </form>
      <p className="my-3 text-center text-xs text-muted-foreground">AI can be wrong. Check what matters against the sources.</p>
    </div>
  );
}

/** What Warsay is doing right now: the current step as a headline, the earlier ones beneath it. */
function Working({ steps, writing }: { steps: (Step & { running?: boolean })[]; writing: boolean }) {
  const current = steps.at(-1);
  if (writing && !steps.length) return null;
  return (
    <div className="mb-2 text-sm text-muted-foreground">
      <p className="flex items-center gap-2">
        {!writing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {writing ? null : current?.running ? <span className="animate-pulse">{current.label}{current.detail ? `: ${current.detail}` : ''}…</span> : steps.length ? 'Thinking about what it found…' : 'Thinking…'}
      </p>
      <Steps steps={steps} />
    </div>
  );
}

function Steps({ steps }: { steps: (Step & { running?: boolean })[] }) {
  const done = steps.filter((s) => !s.running);
  if (!done.length) return null;
  return (
    <ul className="mt-1 space-y-0.5 border-l border-border pl-3 text-xs text-muted-foreground">
      {done.map((s, i) => (
        <li key={i} className="flex min-w-0 items-center gap-1.5">
          <Check className="h-3 w-3 shrink-0 text-emerald-600" />
          <span className="shrink-0 font-medium text-foreground/80">{s.label}</span>
          {s.detail && <span className="truncate">· {s.detail}</span>}
          {s.summary && <span className="shrink-0">· {s.summary}</span>}
        </li>
      ))}
    </ul>
  );
}

function UserMessage({ m, disabled, onEdit }: { m: Msg; disabled: boolean; onEdit: (content: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(m.content);
  const [copied, setCopied] = useState(false);
  const saved = !m.id.startsWith('temp-');
  const copy = async () => { await copyText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  const save = () => { const t = text.trim(); setEditing(false); if (t && t !== m.content) onEdit(t); else setText(m.content); };
  if (editing) {
    return (
      <div className="flex justify-end pt-4 pb-1">
        <div className="w-full max-w-[75%] overflow-hidden rounded-2xl border border-primary/30 bg-primary/5 shadow-sm">
          <textarea value={text} onChange={(e) => setText(e.target.value)} autoFocus aria-label="Edit your message"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === 'Escape') { setText(m.content); setEditing(false); } }}
            className="w-full resize-none bg-transparent px-5 py-3 text-[15px] leading-relaxed outline-none [field-sizing:content]" />
          <div className="flex justify-end gap-1 px-3 pb-2">
            <button type="button" className={ICON_BTN} onClick={() => { setText(m.content); setEditing(false); }} title="Cancel" aria-label="Cancel"><X className="h-3.5 w-3.5" /></button>
            <button type="button" className="rounded-md p-1.5 text-primary hover:bg-primary/10 disabled:opacity-50" onClick={save} disabled={!text.trim()} title="Send again" aria-label="Send again"><Send className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="group flex justify-end pt-3">
      <div className="flex max-w-[75%] flex-col items-end gap-1">
        <div className="flex items-start gap-2">
          <div className={`flex items-center gap-0.5 pt-2 ${HOVER_ROW}`}>
            <button type="button" className={ICON_BTN} onClick={copy} title={copied ? 'Copied' : 'Copy'} aria-label="Copy">{copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}</button>
            {!disabled && saved && <button type="button" className={ICON_BTN} onClick={() => setEditing(true)} title="Edit and ask again" aria-label="Edit and ask again"><Pencil className="h-3.5 w-3.5" /></button>}
          </div>
          <div className="rounded-2xl bg-primary px-5 py-3 text-primary-foreground shadow-sm">
            <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{m.content}</p>
          </div>
        </div>
        {saved && <span className="mr-1 text-[10px] text-muted-foreground/60">{ago(m.createdAt)}</span>}
      </div>
    </div>
  );
}

function AnswerMessage({ m, title, canRegenerate, onRegenerate }: { m: Msg; title: string; canRegenerate: boolean; onRegenerate: () => void }) {
  const [copied, setCopied] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const saved = !m.id.startsWith('stopped-');
  const steps = m.steps ?? [];
  const copy = async () => { await copyText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  return (
    <div className="group flex gap-3 py-2">
      {steps.length ? (
        <button type="button" onClick={() => setShowSteps(!showSteps)} className="mt-0.5 h-5 w-5 shrink-0 rounded-full" title={showSteps ? 'Hide the steps' : `Show the ${steps.length} step${steps.length === 1 ? '' : 's'} Warsay took`} aria-expanded={showSteps} aria-label="Warsay's steps">
          <WarsayMark className={`h-5 w-5 transition-transform duration-300 ${showSteps ? 'rotate-12' : 'opacity-80 hover:opacity-100'}`} />
        </button>
      ) : <WarsayMark className="mt-0.5 h-5 w-5 shrink-0 opacity-80" />}
      <div className="min-w-0 flex-1">
        {showSteps && <div className="mb-2"><Steps steps={steps} /></div>}
        <div className="text-[15px]"><Markdown>{m.content}</Markdown></div>
        {(m.proposals ?? []).map((p) => <ProposalCard key={p.id} p={p} messageId={saved ? m.id : null} />)}
        <div className={`mt-1.5 flex items-center gap-0.5 ${HOVER_ROW}`}>
          <button type="button" className={ICON_BTN} onClick={copy} title={copied ? 'Copied' : 'Copy'} aria-label="Copy">{copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}</button>
          {saved && <ListenButton audio={`/api/chat/messages/${m.id}/audio`} title="Warsay" subtitle={title} iconOnly className={ICON_BTN} />}
          {canRegenerate && saved && <button type="button" className={ICON_BTN} onClick={onRegenerate} title="Regenerate" aria-label="Regenerate"><RefreshCw className="h-3.5 w-3.5" /></button>}
        </div>
      </div>
    </div>
  );
}

function ProposalCard({ p, messageId }: { p: Proposal; messageId: string | null }) {
  const [state, setState] = useState<{ busy?: boolean; done?: { result: string; href?: string }; error?: string }>(p.done ? { done: { result: p.done.result, href: `/items/${p.postId}` } } : {});
  async function confirm() {
    if (!messageId) return;
    setState({ busy: true });
    const res = await fetch(`/api/chat/messages/${messageId}/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proposalId: p.id }) });
    const body = (await res.json().catch(() => ({}))) as { result?: string; href?: string; error?: string };
    setState(res.ok ? { done: { result: body.result ?? 'Done.', href: body.href } } : { error: body.error ?? 'It could not be done.' });
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm">
      <span className="min-w-0 flex-1">{p.label}</span>
      {state.done ? (
        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400"><Check className="h-4 w-4" />{state.done.result}{state.done.href && <Link className="underline" href={state.done.href}>Open</Link>}</span>
      ) : (
        <button type="button" onClick={confirm} disabled={!messageId || state.busy} className="btn btn-primary h-8" title={messageId ? 'Do it' : 'Available once the answer is finished'}>
          {state.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Confirm
        </button>
      )}
      {state.error && <span className="w-full text-xs text-destructive">{state.error}</span>}
    </div>
  );
}
