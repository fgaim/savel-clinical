'use client';

/**
 * ⌘K omni-search (savel-core OmniSearchModal, rebuilt on cmdk + Radix Dialog for keyboard and
 * screen-reader support). Searches patients, flags and knowledge through /api/search, and jumps to
 * any page. Styling follows Savel's modal: blurred backdrop, 580 px card, footer key hints.
 */
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Search, Loader2, CornerDownLeft, UserRound, TriangleAlert, BookOpen, CalendarCheck2, ListTodo, Users, MessagesSquare,
  Newspaper, ChartColumnBig, Scale, FlaskConical, Settings, Clapperboard, type LucideIcon,
} from 'lucide-react';

type Hit = { kind: 'patient' | 'flag' | 'kb'; id: string; title: string; subtitle?: string; href: string; severity?: 'RED' | 'AMBER' | 'INFO' };

const PAGES: { label: string; href: string; icon: LucideIcon; keywords?: string }[] = [
  { label: 'Today', href: '/today', icon: CalendarCheck2, keywords: 'home schedule appointments' },
  { label: 'Worklist', href: '/worklist', icon: ListTodo, keywords: 'flags review red amber' },
  { label: 'Patients', href: '/patients', icon: Users },
  { label: 'Assistant', href: '/chat', icon: MessagesSquare, keywords: 'chat ask evidence question' },
  { label: 'Clinic briefs', href: '/briefs', icon: Newspaper, keywords: 'weekly report' },
  { label: 'Cohort insights', href: '/cohort', icon: ChartColumnBig, keywords: 'population treat to target remission' },
  { label: 'Rules', href: '/rules', icon: Scale, keywords: 'thresholds versions approval' },
  { label: 'Knowledge base', href: '/knowledge', icon: BookOpen, keywords: 'eular ema pubmed guideline' },
  { label: 'Evaluation', href: '/eval', icon: FlaskConical, keywords: 'metrics precision recall' },
  { label: 'Journey replay', href: '/journeys', icon: Clapperboard, keywords: 'demo story timeline replay year' },
  { label: 'Settings', href: '/settings', icon: Settings },
];

const KIND: Record<Hit['kind'], { label: string; icon: LucideIcon; cls: string }> = {
  patient: { label: 'Patient', icon: UserRound, cls: 'bg-primary/10 text-primary' },
  flag: { label: 'Flag', icon: TriangleAlert, cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  kb: { label: 'Evidence', icon: BookOpen, cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-400' },
};

/** Open state plus the global ⌘K / Ctrl+K shortcut. */
export function useCommandPalette(enabled = true) {
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [enabled]);
  return { isOpen, setOpen, open: useCallback(() => setOpen(true), []) };
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);

  // Clear the query when the palette closes (state adjusted during render, not in an effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setQ('');
  }
  const term = q.trim();
  const shown = term.length < 2 ? [] : hits;

  useEffect(() => {
    if (term.length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctl.signal });
        if (res.ok) setHits(((await res.json()) as { hits: Hit[] }).hits);
      } catch {
        /* aborted */
      } finally {
        setLoading(false);
      }
    }, 150);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [term]);

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  const groups = (['patient', 'flag', 'kb'] as const).map((k) => ({ k, items: shown.filter((h) => h.kind === k) })).filter((g) => g.items.length);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content className="fixed inset-x-4 top-[12%] z-[71] mx-auto w-auto max-w-[580px] sm:inset-x-0 sm:top-[15%]" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">Search Savel Clinical</Dialog.Title>
          <Command shouldFilter={false} className="overflow-hidden rounded-xl border border-border bg-card shadow-2xl" loop>
            <div className="flex items-center gap-3 border-b border-border px-4 py-3.5">
              {loading ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : <Search className="h-5 w-5 text-muted-foreground" />}
              <Command.Input value={q} onValueChange={setQ} autoFocus placeholder="Search patients, flags, evidence or pages…" className="flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground/70" />
            </div>
            <Command.List className="max-h-[min(60vh,420px)] overflow-y-auto overscroll-contain py-2">
              <Command.Empty className="px-4 py-10 text-center text-sm text-muted-foreground">{q.trim().length < 2 ? 'Type at least two characters.' : loading ? 'Searching…' : 'No results.'}</Command.Empty>
              {groups.map((g) => (
                <Command.Group key={g.k} heading={`${KIND[g.k].label}s`} className="px-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground/70">
                  {g.items.map((h) => {
                    const K = KIND[h.kind];
                    return (
                      <Command.Item key={`${h.kind}-${h.id}`} value={`${h.kind}-${h.id}`} onSelect={() => go(h.href)} className="group flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm data-[selected=true]:bg-primary/10">
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${K.cls}`}><K.icon className="h-4 w-4" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{h.title}</span>
                          {h.subtitle && <span className="block truncate text-xs text-muted-foreground">{h.subtitle}</span>}
                        </span>
                        {h.severity && <span className={`sev-pill sev-${h.severity.toLowerCase()}`}>{h.severity === 'INFO' ? 'Info' : h.severity === 'RED' ? 'Red' : 'Amber'}</span>}
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              ))}
              <Command.Group heading="Pages" className="px-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground/70">
                {PAGES.filter((p) => !q.trim() || `${p.label} ${p.keywords ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())).map((p) => (
                  <Command.Item key={p.href} value={`page-${p.href}`} onSelect={() => go(p.href)} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm data-[selected=true]:bg-primary/10">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"><p.icon className="h-4 w-4" /></span>
                    <span className="flex-1">{p.label}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            </Command.List>
            <div className="flex items-center gap-4 border-t border-border bg-muted/20 px-4 py-2.5 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1.5"><kbd className="kbd">↑</kbd><kbd className="kbd">↓</kbd>navigate</span>
              <span className="flex items-center gap-1.5"><kbd className="kbd"><CornerDownLeft className="h-3 w-3" /></kbd>open</span>
              <span className="flex items-center gap-1.5"><kbd className="kbd">esc</kbd>close</span>
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
