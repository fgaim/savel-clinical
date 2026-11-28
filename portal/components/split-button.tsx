'use client';

import { useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, Download } from 'lucide-react';
import { copyText } from '@/components/copy-button';

/**
 * A button with a default action and a menu of related ones (e.g. open the original, or copy its
 * link), so optional actions group under one control instead of crowding the page.
 * Options are plain data so server components can pass them: a link to open or download, or text
 * to copy (a path starting with "/" is copied as a full URL on this site).
 */
export type SplitOption =
  | { label: string; href: string; external?: boolean; download?: boolean; title?: string }
  | { label: string; copy: string; title?: string };

const t = { main: 'btn rounded-r-none', single: 'btn', menu: 'btn -ml-px rounded-l-none px-1.5' };

/** `fill`: as wide as its container (a side panel), the main action taking the room. */
export function SplitButton({ label, href, external = false, download = false, title, options, menuLabel = 'More options', fill = false }: {
  label: React.ReactNode;
  href: string;
  external?: boolean;
  download?: boolean;
  title?: string;
  options: SplitOption[];
  menuLabel?: string;
  fill?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const ext = { ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}), ...(download ? { download: true } : {}) };

  async function copy(o: { label: string; copy: string }) {
    await copyText(o.copy.startsWith('/') ? `${window.location.origin}${o.copy}` : o.copy);
    setCopied(o.label);
    setTimeout(() => { setCopied(null); setOpen(false); }, 900);
  }

  // Nothing optional to offer: a plain button, not a menu with nothing in it.
  if (!options.length) return <a className={`${t.single} ${fill ? 'w-full' : ''}`} href={href} title={title} {...ext}>{label}</a>;

  return (
    <div className={`relative ${fill ? 'flex w-full' : 'inline-flex'} ${open ? 'z-40' : ''}`} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      {open && <div className="fixed inset-0 z-[-1]" aria-hidden onClick={() => setOpen(false)} />}
      <a className={`${t.main} ${fill ? 'flex-1' : ''}`} href={href} title={title} {...ext}>{label}</a>
      <button
        type="button"
        className={t.menu}
        aria-label={menuLabel}
        title={menuLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronDown className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" tabIndex={-1} ref={(el) => el?.focus({ preventScroll: true })} className="absolute top-full right-0 mt-1 w-56 rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none">
          {options.map((o) => {
            const cls = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none';
            if ('copy' in o) {
              const done = copied === o.label;
              return (
                <button key={o.label} type="button" role="menuitem" className={cls} title={o.title} onClick={() => copy(o)}>
                  {done ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4 text-muted-foreground" />}
                  {done ? 'Copied' : o.label}
                </button>
              );
            }
            const Icon = o.download ? Download : ExternalLink;
            return (
              <a key={o.label} role="menuitem" className={cls} href={o.href} title={o.title} download={o.download || undefined}
                {...(o.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} onClick={() => setOpen(false)}>
                <Icon className="h-4 w-4 text-muted-foreground" />{o.label}
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
