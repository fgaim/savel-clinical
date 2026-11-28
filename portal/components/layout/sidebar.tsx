'use client';

/**
 * Collapsible, viewport-fixed grouped AppShell with UserMenu context popover
 * (ported faithfully from erena.fyi/portal/components/layout/sidebar.tsx).
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useRef, useEffect, Fragment } from 'react';
import {
  Activity, ArrowLeft, BookOpen, ChevronUp, ClipboardList, FlaskConical, Gauge, LayoutDashboard, LogOut, Menu,
  MessageSquareText, PanelLeftClose, PanelLeftOpen, Scale, ScrollText, Settings,
  Shield, SlidersHorizontal, Triangle, Users, X, type LucideIcon,
} from 'lucide-react';
import { ThemeMenu } from '@/components/theme-picker';
import { Logo, Wordmark } from '@/components/logo';
import { Avatar } from '@/components/avatar';
import { PrototypeBanner } from '@/components/prototype-banner';

export type NavCounts = { redFlags: number; amberFlags: number; conflicts: number };
export type ShellUser = { name: string | null; email: string; role: string; image?: string | null };

type Item = { href: string; label: string; icon: LucideIcon; badge?: number; exact?: boolean };
type Group = { id: string; title: string; hint: string; items: Item[] };

function groupsFor(area: 'app' | 'admin', c: NavCounts): { top: Item[]; groups: Group[] } {
  if (area === 'admin') {
    return {
      top: [
        { href: '/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true },
        { href: '/admin/users', label: 'Users', icon: Users },
      ],
      groups: [
        {
          id: 'adm-quality',
          title: 'Quality & Cost',
          hint: 'Spend, evaluation, and audit trail',
          items: [
            { href: '/admin/spend', label: 'LLM Spend', icon: Gauge },
            { href: '/eval', label: 'Evaluation', icon: FlaskConical },
            { href: '/admin/audit', label: 'Audit Log', icon: ScrollText },
          ],
        },
        {
          id: 'adm-platform',
          title: 'Platform',
          hint: 'Prompts, jobs, and configuration',
          items: [
            { href: '/admin/prompts', label: 'Prompts', icon: MessageSquareText },
            { href: '/admin/jobs', label: 'Background Jobs', icon: Activity },
            { href: '/admin/config', label: 'Configuration', icon: SlidersHorizontal },
          ],
        },
      ],
    };
  }
  return {
    top: [
      { href: '/worklist', label: 'Worklist', icon: ClipboardList, badge: c.redFlags },
      { href: '/patients', label: 'Patients', icon: Users },
      { href: '/qa', label: 'Evidence Q&A', icon: MessageSquareText },
    ],
    groups: [
      {
        id: 'clinical-logic',
        title: 'Clinical Logic',
        hint: 'Deterministic rules, evidence, and metrics',
        items: [
          { href: '/rules', label: 'Rules Engine', icon: Scale },
          { href: '/knowledge', label: 'Knowledge Base', icon: BookOpen },
          { href: '/eval', label: 'Evaluation', icon: FlaskConical },
        ],
      },
      {
        id: 'workspace',
        title: 'Workspace',
        hint: 'Appearance and preferences',
        items: [
          { href: '/settings/appearance', label: 'Settings', icon: Settings },
        ],
      },
    ],
  };
}

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; SameSite=Lax`;
}

function CountBadge({ n, corner }: { n?: number; corner?: boolean }) {
  if (!n) return null;
  if (corner) return <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-background" aria-hidden />;
  return (
    <span className="ml-auto inline-flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold leading-none text-white tabular-nums">
      {n > 99 ? '99+' : n}
    </span>
  );
}

function NavLink({ item, collapsed, active, pending, onNavigate }: { item: Item; collapsed: boolean; active: boolean; pending?: boolean; onNavigate: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={collapsed ? `${item.label}${item.badge ? ` (${item.badge})` : ''}` : undefined}
      className={`group relative flex items-center rounded-lg px-2 py-2 transition-colors md:py-1.5 ${active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'} ${pending ? 'opacity-80' : ''}`}
    >
      <span className="relative flex-shrink-0">
        <Icon className={`h-[18px] w-[18px] ${pending ? 'animate-pulse' : ''}`} />
        {collapsed && <CountBadge n={item.badge} corner />}
      </span>
      {!collapsed && <span className="ml-3 flex-1 overflow-hidden text-sm whitespace-nowrap">{item.label}</span>}
      {!collapsed && <CountBadge n={item.badge} />}
      {collapsed && (
        <span className="pointer-events-none absolute left-full z-50 ml-2 rounded border border-border bg-popover px-2 py-1 text-xs whitespace-nowrap text-popover-foreground opacity-0 shadow-md transition-opacity group-hover:opacity-100">
          {item.label}
          {item.badge ? <span className="ml-1.5 tabular-nums text-muted-foreground">{item.badge > 99 ? '99+' : item.badge}</span> : null}
        </span>
      )}
    </Link>
  );
}

function UserMenu({ user, collapsed, version, logout }: { user: ShellUser; collapsed: boolean; version: string; logout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const name = user.name || user.email;
  return (
    <div className="relative border-t border-border p-2" ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center rounded-lg px-0.5 py-2 transition-colors hover:bg-muted" title={collapsed ? name : undefined}>
        <Avatar user={user} size={32} />
        {!collapsed && (
          <>
            <span className="ml-3 min-w-0 flex-1 text-left">
              <span className="block truncate text-xs font-medium">{name}</span>
              <span className="block text-[10px] text-muted-foreground capitalize">{user.role.toLowerCase()}</span>
            </span>
            <ChevronUp className={`h-4 w-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
          </>
        )}
      </button>
      {open && (
        <div className={`absolute bottom-full left-2 z-50 mb-1 ${collapsed ? 'w-64' : 'w-[calc(100%-1rem)]'} overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg`}>
          <div className="border-b border-border px-3 py-2 text-xs text-muted-foreground">
            <div className="truncate">{user.email}</div>
            <div className="mt-0.5 text-[10px] tabular-nums opacity-80">Savel Clinical v{version}</div>
          </div>
          <div className="p-1">
            <ThemeMenu />
            <Link href="/settings/appearance" onClick={() => setOpen(false)} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <Settings className="h-4 w-4" />Settings
            </Link>
            <form action={logout}>
              <button type="submit" className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                <LogOut className="h-4 w-4" />Sign out
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function AppShell({
  children, user, isAdmin, area, counts, initialCollapsed, initialFolded, version, logout,
}: {
  children: React.ReactNode;
  user: ShellUser;
  isAdmin: boolean;
  area: 'app' | 'admin';
  counts: NavCounts;
  initialCollapsed: boolean;
  initialFolded: string[];
  version: string;
  logout: () => Promise<void>;
}) {
  const pathname = usePathname();
  const resolvedArea = pathname.startsWith('/admin') ? 'admin' : area;
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [folded, setFolded] = useState<string[]>(initialFolded);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{ from: string; to: string } | null>(null);
  const optimisticPath = pendingNav && pendingNav.from === pathname ? pendingNav.to : pathname;

  const nav = groupsFor(resolvedArea, counts);
  const isActive = (i: Item) => (i.exact ? optimisticPath === i.href : optimisticPath === i.href || optimisticPath.startsWith(`${i.href}/`));
  const isPending = (i: Item) => Boolean(pendingNav && pendingNav.from === pathname && pendingNav.to === i.href && pathname !== i.href);

  const toggleCollapsed = () => {
    setCollapsed(!collapsed);
    setCookie('clinical_sidebar_collapsed', String(!collapsed));
  };
  const toggleGroup = (id: string) => {
    const next = folded.includes(id) ? folded.filter((g) => g !== id) : [...folded, id];
    setFolded(next);
    setCookie('clinical_sidebar_folded', next.join(','));
  };

  const c = collapsed && !mobileOpen;
  const close = () => setMobileOpen(false);
  const navigateTo = (href: string) => {
    setMobileOpen(false);
    if (href !== pathname) setPendingNav({ from: pathname, to: href });
  };

  return (
    <div className="min-h-screen bg-page-surface">
      <div className={`fixed inset-0 z-40 bg-black/50 transition-opacity md:hidden ${mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={close} />
      <aside className={`fixed top-0 bottom-0 left-0 z-50 flex flex-col border-r border-border bg-card transition-all duration-300 ${c ? 'w-[52px]' : 'w-64'} ${mobileOpen ? 'visible translate-x-0' : 'invisible -translate-x-full md:visible md:translate-x-0'}`}>
        <div className={`flex h-16 shrink-0 items-center ${c ? 'justify-center px-2' : 'justify-between px-3'}`}>
          {!c && (
            <Link href={resolvedArea === 'admin' ? '/admin' : '/worklist'} className="flex items-center gap-2 overflow-hidden pl-1">
              <Logo size={28} />
              <span className="flex flex-col">
                <Wordmark className="text-base leading-4" />
                <span className={`mt-0.5 text-[10px] leading-3 font-medium ${resolvedArea === 'admin' ? 'text-accent' : 'text-muted-foreground'}`}>
                  {resolvedArea === 'admin' ? 'Admin Area' : `v${version}`}
                </span>
              </span>
            </Link>
          )}
          <button type="button" onClick={toggleCollapsed} className="hidden rounded-md p-1.5 text-muted-foreground hover:bg-muted md:flex" aria-label={c ? 'Expand sidebar' : 'Collapse sidebar'}>
            {c ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
          <button type="button" onClick={close} className="rounded-md p-2 text-muted-foreground hover:bg-muted md:hidden" aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-x-hidden overflow-y-auto px-2 py-2">
          {nav.top.map((i) => <NavLink key={i.href} item={i} collapsed={c} active={isActive(i)} pending={isPending(i)} onNavigate={() => navigateTo(i.href)} />)}
          {nav.groups.map((g) => {
            const isFolded = !c && folded.includes(g.id);
            const shown = g.items.filter((i) => !isFolded || isActive(i));
            const hidden = isFolded ? g.items.filter((i) => !isActive(i)).reduce((s, i) => s + (i.badge ?? 0), 0) : 0;
            return (
              <div key={g.id} role="group" aria-label={g.title} className="pt-3">
                {c ? <div className="mx-2 mb-1 border-t border-border" /> : (
                  <button type="button" onClick={() => toggleGroup(g.id)} aria-expanded={!isFolded} title={`${g.hint} · ${isFolded ? 'show' : 'hide'}`} className="flex w-full items-center gap-1 px-2 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground/70 uppercase transition-colors hover:text-foreground">
                    {g.title}
                    <Triangle aria-hidden className={`h-2 w-2 fill-current transition-transform ${isFolded ? 'rotate-180' : ''}`} />
                    <CountBadge n={hidden} />
                  </button>
                )}
                <div className="space-y-0.5">
                  {shown.map((i) => <Fragment key={i.href}><NavLink item={i} collapsed={c} active={isActive(i)} pending={isPending(i)} onNavigate={() => navigateTo(i.href)} /></Fragment>)}
                </div>
              </div>
            );
          })}
          <div className="mx-1 my-3 border-t border-border" />
          {resolvedArea === 'admin'
            ? <NavLink item={{ href: '/worklist', label: 'Back to Portal', icon: ArrowLeft }} collapsed={c} active={false} onNavigate={() => navigateTo('/worklist')} />
            : isAdmin && <NavLink item={{ href: '/admin', label: 'Admin Area', icon: Shield }} collapsed={c} active={false} onNavigate={() => navigateTo('/admin')} />}
        </nav>

        <UserMenu user={user} collapsed={c} version={version} logout={logout} />
      </aside>

      <div className={`min-h-screen transition-all duration-300 ${c ? 'md:pl-[52px]' : 'md:pl-64'}`}>
        <PrototypeBanner />
        <div className="sticky top-8 z-30 flex h-14 items-center border-b border-border bg-card px-4 md:hidden">
          <button type="button" onClick={() => setMobileOpen(true)} className="-ml-2 mr-3 p-2" aria-label="Open menu"><Menu className="h-6 w-6" /></button>
          <Logo size={24} /><Wordmark className="ml-2" />
        </div>
        <main className="max-w-[96rem] px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
