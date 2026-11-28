import Link from 'next/link';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, type LucideIcon, Search } from 'lucide-react';
import type { Action, Harm, Stance, Veracity } from '@/generated/prisma/client';
import { AutoForm } from '@/components/auto-form';
import { SearchInput } from '@/components/search-input';

export const ACTION_META: Record<Action, { label: string; cls: string; dot: string; desc: string; who: string }> = {
  REBUT: { label: 'Rebut', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', dot: 'bg-amber-500', desc: 'False or misleading claims against Eritrea.', who: 'Answer with a sourced rebuttal.' },
  FLAG: { label: 'Flag', cls: 'bg-red-500/15 text-red-700 dark:text-red-300', dot: 'bg-red-500', desc: 'Abuse, dehumanization or incitement.', who: 'Report it to the platform it is on.' },
  AMPLIFY: { label: 'Amplify', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', dot: 'bg-emerald-500', desc: 'Accurate content that strengthens Eritrea’s case.', who: 'Share it more widely.' },
  NO_ACTION: { label: 'No action', cls: 'bg-muted text-muted-foreground', dot: 'bg-muted-foreground', desc: 'Kept in the feed.', who: 'Nothing to do.' },
};

export function ActionBadge({ action }: { action: Action | null }) {
  if (!action) return <Badge cls="bg-muted text-muted-foreground">untriaged</Badge>;
  const m = ACTION_META[action];
  return <Badge cls={m.cls}>{m.label}</Badge>;
}

/** Shown on Rebut items whose central claim still needs checking before anyone answers. */
export function needsFactCheck(it: { action: Action | null; finalAction?: Action | null; veracity: Veracity | null }): boolean {
  return (it.finalAction ?? it.action) === 'REBUT' && it.veracity === 'UNVERIFIED';
}

export function FactCheckBadge() {
  return <Badge cls="bg-sky-500/15 text-sky-700 dark:text-sky-300">needs fact-check</Badge>;
}

export function HarmBadge({ harm }: { harm: Harm | null }) {
  if (!harm || harm === 'NONE') return null;
  return <Badge cls="bg-red-600/15 text-red-700 dark:text-red-300">{harm.toLowerCase()}</Badge>;
}

const VERACITY_LABEL: Record<Veracity, string> = { SUPPORTED: 'accurate', REFUTED: 'false', MISLEADING: 'misleading', UNVERIFIED: 'unverified', NOT_A_CLAIM: 'opinion' };

export function VeracityBadge({ v }: { v: Veracity | null }) {
  if (!v) return null;
  const cls = v === 'REFUTED' || v === 'MISLEADING' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : v === 'SUPPORTED' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground';
  return <Badge cls={cls}>{VERACITY_LABEL[v]}</Badge>;
}

export const STANCE_META: Record<Stance, { label: string; cls: string; desc: string }> = {
  HOSTILE: { label: 'hostile', cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300', desc: 'Attacks or seeks to harm Eritrea, its people or standing' },
  CRITICAL: { label: 'critical', cls: 'bg-orange-500/10 text-orange-700 dark:text-orange-300', desc: 'Criticises policies or conditions, without hostility toward the nation' },
  NEUTRAL: { label: 'neutral', cls: 'bg-muted text-muted-foreground', desc: 'Reports or mentions without taking a side' },
  SUPPORTIVE: { label: 'supportive', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', desc: 'Favourable to Eritrea’s case, standing or people' },
};

/** The author's stance toward Eritrea (E131). `quiet` hides neutral, for dense lists. */
export function StanceBadge({ s, quiet = false }: { s: Stance | null; quiet?: boolean }) {
  if (!s || (quiet && s === 'NEUTRAL')) return null;
  const m = STANCE_META[s];
  return <span title={`Stance toward Eritrea: ${m.desc}`}><Badge cls={m.cls}>{m.label}</Badge></span>;
}

export function Badge({ children, cls }: { children: React.ReactNode; cls?: string }) {
  return <span className={clsx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap', cls)}>{children}</span>;
}

export type Crumb = { label: string; href?: string };

/** A long title shortened for the last crumb (the full title is the page heading). */
export function crumbText(s: string, max = 60): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/**
 * Breadcrumb trail (Savel convention): the way back to the listing sits above the title on
 * every detail page and sub-page, so it is always in the same place. The last crumb is the
 * current page and is not a link.
 */
export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-2 flex min-w-0 items-center text-sm text-muted-foreground">
      {crumbs.map((c, i) => (
        <span key={i} className={clsx('flex items-center', i === crumbs.length - 1 && 'min-w-0')}>
          {i > 0 && <ChevronRight aria-hidden className="mx-2 h-4 w-4 shrink-0" />}
          {c.href && i < crumbs.length - 1
            ? <Link href={c.href} className="whitespace-nowrap hover:text-foreground">{c.label}</Link>
            : <span aria-current={i === crumbs.length - 1 ? 'page' : undefined} className="truncate">{c.label}</span>}
        </span>
      ))}
    </nav>
  );
}

export function PageHeader({ title, subtitle, icon: Icon, crumbs, children }: { title: string; subtitle?: React.ReactNode; icon?: LucideIcon; crumbs?: Crumb[]; children?: React.ReactNode }) {
  return (
    <>
    {crumbs && <Breadcrumbs crumbs={crumbs} />}
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-start gap-3">
        {/* {Icon && <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>} */}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
    </>
  );
}

export function Stat({ label, value, href, tone, hint, icon: Icon }: { label: string; value: React.ReactNode; href?: string; tone?: string; hint?: string; icon?: LucideIcon }) {
  const body = (
    <div className="panel h-full p-4 transition-colors hover:border-primary/40">
      <div className="flex items-center justify-between">
        <span className="label">{label}</span>
        {Icon && <Icon className={clsx('h-4 w-4', tone ?? 'text-muted-foreground')} />}
      </div>
      <div className={clsx('mt-2 text-3xl font-semibold tabular-nums', tone)}>{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

export function timeAgo(d: Date | null | undefined): string {
  if (!d) return '-';
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 30 * 86400) return `${Math.round(s / 86400)}d ago`;
  return new Date(d).toISOString().slice(0, 10);
}

export function Empty({ children, icon: Icon }: { children: React.ReactNode; icon?: LucideIcon }) {
  return (
    <div className="panel flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
      {Icon && <Icon className="h-8 w-8 opacity-50" />}
      <div>{children}</div>
    </div>
  );
}

/**
 * Page-number pagination driven by the URL (server-rendered, no client state).
 * `href(page)` builds the link for a page, keeping the other filters.
 */
export function Pagination({ page, pageSize, total, href }: { page: number; pageSize: number; total: number; href: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (!total) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const nums = [...new Set([1, page - 1, page, page + 1, pages].filter((p) => p >= 1 && p <= pages))].sort((a, b) => a - b);
  return (
    <nav className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm" aria-label="Pagination">
      <span className="text-muted-foreground">{from}–{to} of {total.toLocaleString()}</span>
      {pages > 1 && <div className="flex items-center gap-1">
        {page > 1 ? <Link className="btn btn-ghost px-2" href={href(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Link> : <span className="btn btn-ghost px-2 opacity-40"><ChevronLeft className="h-4 w-4" /></span>}
        {nums.map((n, i) => (
          <span key={n} className="flex items-center">
            {i > 0 && n - nums[i - 1] > 1 && <span className="px-1 text-muted-foreground">…</span>}
            <Link href={href(n)} aria-current={n === page ? 'page' : undefined} className={clsx('min-w-8 rounded-lg px-2 py-1 text-center tabular-nums transition-colors', n === page ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>{n}</Link>
          </span>
        ))}
        {page < pages ? <Link className="btn btn-ghost px-2" href={href(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Link> : <span className="btn btn-ghost px-2 opacity-40"><ChevronRight className="h-4 w-4" /></span>}
      </div>}
    </nav>
  );
}

/** Build a URL from a base path and query params, dropping empty values. */
export function urlWith(base: string, params: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

export function pageParam(v: string | undefined): number {
  const n = Number(v ?? 1);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

/** A titled panel on a settings-style sub-page. */
export function SectionPanel({ icon: Icon, title, text, children, className }: { icon: LucideIcon; title: string; text?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={clsx('panel p-5', className)}>
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="h-4 w-4" /></span>
        <div><h2 className="font-semibold">{title}</h2>{text && <p className="text-sm text-muted-foreground">{text}</p>}</div>
      </div>
      {children}
    </section>
  );
}

/**
 * The search box for any list that can grow. A plain GET form: it keeps the list's other
 * parameters (tab, filter) and starts again at page 1.
 */
export function ListSearch({ action, q, placeholder, keep = {} }: { action: string; q?: string; placeholder: string; keep?: Record<string, string | undefined> }) {
  return (
    <AutoForm action={action} className="relative w-full sm:w-72" role="search">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <SearchInput className="input h-9 pl-9" type="search" name="q" value={q} placeholder={placeholder} aria-label={placeholder} />
    </AutoForm>
  );
}
