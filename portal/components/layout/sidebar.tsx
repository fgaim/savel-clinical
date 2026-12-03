'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useRef, useEffect, Fragment } from 'react';
import {
  LayoutDashboard, Users, BookOpen, Shield, PanelLeftClose, PanelLeftOpen, X, Menu, Settings, LogOut, ChevronUp, Triangle, UserRound,
  LifeBuoy, SlidersHorizontal, Database, Gauge, ScrollText, FlaskConical, ArrowLeft, Bell, MessageSquareText, MessagesSquare, CalendarClock,
  Activity, CalendarCheck2, ListTodo, Scale, ChartColumnBig, Newspaper, HeartPulse, ClipboardList, NotebookPen, CalendarDays, Search, VenetianMask, Undo2, Clapperboard, type LucideIcon,
} from 'lucide-react';
import { ThemeMenu } from '@/components/theme-picker';
import { Logo, Wordmark } from '@/components/logo';
import { Avatar } from '@/components/avatar';
import { useDatePrefs } from '@/components/when';
import { formatTime } from '@/lib/datetime';
import { CommandPalette, useCommandPalette } from '@/components/command-palette';

/** `hidden`: sidebar hrefs an admin hid (Configuration → Features). */
export type NavCounts = { notifications: number; worklistRed: number; rulesReview: number; proPending: number; hidden: string[] };
export type ShellUser = { name: string | null; email: string; role: string; image: string | null; title?: string | null };
export type ShellArea = 'app' | 'admin' | 'patient';

type Item = { href: string; label: string; icon: LucideIcon; badge?: number; exact?: boolean; clinician?: boolean };
type Group = { id: string; title: string; hint: string; items: Item[] };

const HOME: Record<ShellArea, string> = { app: '/today', admin: '/admin', patient: '/me' };

function groupsFor(area: ShellArea, c: NavCounts): { top: Item[]; groups: Group[] } {
  if (area === 'admin') {
    return {
      top: [
        { href: '/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true },
        { href: '/admin/users', label: 'People', icon: Users },
      ],
      groups: [
        { id: 'adm-quality', title: 'Quality & cost', hint: 'How well it works', items: [
          { href: '/admin/spend', label: 'LLM spend', icon: Gauge },
          { href: '/eval', label: 'Evaluation', icon: FlaskConical },
          { href: '/admin/audit', label: 'Audit log', icon: ScrollText },
        ] },
        { id: 'adm-platform', title: 'Platform', hint: 'How Savel Clinical runs', items: [
          { href: '/admin/config', label: 'Configuration', icon: SlidersHorizontal },
          { href: '/admin/prompts', label: 'Prompts', icon: MessageSquareText },
          { href: '/admin/data', label: 'Synthetic data', icon: Database },
          { href: '/admin/jobs', label: 'Background jobs', icon: Activity },
          { href: '/admin/schedules', label: 'Schedules', icon: CalendarClock },
        ] },
      ],
    };
  }
  if (area === 'patient') {
    return {
      top: [
        { href: '/me', label: 'My health', icon: HeartPulse, exact: true },
        { href: '/me/questionnaires', label: 'Questionnaires', icon: ClipboardList },
        { href: '/me/diary', label: 'Symptom diary', icon: NotebookPen },
        { href: '/me/visits', label: 'Visits & labs', icon: CalendarDays },
      ],
      groups: [
        { id: 'p-account', title: 'Account', hint: 'Your settings', items: [
          { href: '/settings', label: 'Settings', icon: Settings },
        ] },
      ],
    };
  }
  return {
    top: [
      { href: '/today', label: 'Today', icon: CalendarCheck2, exact: true },
      { href: '/worklist', label: 'Worklist', icon: ListTodo, badge: c.worklistRed },
      { href: '/patients', label: 'Patients', icon: Users },
      { href: '/chat', label: 'Assistant', icon: MessagesSquare },
      { href: '/briefs', label: 'Clinic briefs', icon: Newspaper },
    ],
    groups: [
      { id: 'insight', title: 'Insights', hint: 'How the cohort is doing', items: [
        { href: '/cohort', label: 'Cohort insights', icon: ChartColumnBig, clinician: true },
        { href: '/eval', label: 'Evaluation', icon: FlaskConical, clinician: true },
        { href: '/journeys', label: 'Journey replay', icon: Clapperboard },
      ] },
      { id: 'logic', title: 'Clinical logic', hint: 'Rules and evidence behind every flag', items: [
        { href: '/rules', label: 'Rules', icon: Scale, badge: c.rulesReview },
        { href: '/knowledge', label: 'Knowledge base', icon: BookOpen },
      ] },
      { id: 'workspace', title: 'Workspace', hint: 'Help and your account', items: [
        { href: '/notifications', label: 'Notifications', icon: Bell, badge: c.notifications },
        { href: '/guide', label: 'Guide', icon: LifeBuoy },
        { href: '/settings', label: 'Settings', icon: Settings },
      ] },
    ],
  };
}

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; SameSite=Lax`;
}

/** A count at the end of an expanded row; `corner`, on a collapsed icon, is a small dot so it never hides the icon. */
function CountBadge({ n, corner }: { n?: number; corner?: boolean }) {
  if (!n) return null;
  if (corner) return <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-background" aria-hidden />;
  return (
    <span className={`${corner ? 'absolute -top-1.5 -right-1.5' : 'ml-auto'} inline-flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold leading-none text-white tabular-nums`}>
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
        <span className="pointer-events-none absolute left-full z-50 ml-2 rounded border border-border bg-popover px-2 py-1 text-xs whitespace-nowrap text-popover-foreground opacity-0 shadow-md transition-opacity group-hover:opacity-100">{item.label}{item.badge ? <span className="ml-1.5 tabular-nums text-muted-foreground">{item.badge > 99 ? '99+' : item.badge}</span> : null}</span>
      )}
    </Link>
  );
}

function UserMenu({ user, collapsed, version, logout }: { user: ShellUser; collapsed: boolean; version: string; logout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Close on outside click (a document listener is the one thing that needs an effect here).
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const name = user.name || user.email;
  return (
    <div className="relative p-2" ref={ref}>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center rounded-lg px-0.5 py-2 transition-colors hover:bg-muted" title={collapsed ? name : undefined}>
        <Avatar user={user} size={32} />
        {!collapsed && (
          <>
            <span className="ml-3 min-w-0 flex-1 text-left">
              <span className="block truncate text-xs font-medium">{name}</span>
              <span className="block truncate text-[10px] text-muted-foreground">{user.title || roleName(user.role)}</span>
            </span>
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          </>
        )}
      </button>
      {open && (
        <div className={`absolute bottom-full left-2 z-50 mb-1 ${collapsed ? 'w-64' : 'w-[calc(100%-1rem)]'} overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg`}>
          <div className="border-b border-border px-3 py-2 text-xs text-muted-foreground">
            <div className="truncate">{user.email}</div>
            <div className="mt-0.5 text-[10px] tabular-nums opacity-80" title="Platform version">Savel Clinical v{version}</div>
          </div>
          <div className="p-1">
            <ThemeMenu />
            <Link href="/settings/profile" onClick={() => setOpen(false)} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"><UserRound className="h-4 w-4" />User Profile</Link>
            <form action={logout}><button className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"><LogOut className="h-4 w-4" />Sign out</button></form>
          </div>
        </div>
      )}
    </div>
  );
}

/** App shell: collapsible, grouped sidebar (state in cookies so the server renders it as left). */
const ROLE_NAMES: Record<string, string> = { PATIENT: 'Patient', NURSE: 'Specialist nurse', CLINICIAN: 'Rheumatologist', CLINICAL_LEAD: 'Clinical lead', ADMIN: 'Admin' };
const roleName = (r: string) => ROLE_NAMES[r] ?? r;

export type ShellDemo = { available: boolean; realRole?: string | null; acting: { realName: string; until: number } | null };

/** While demoing as a persona: who is really signed in, and one click back. */
function DemoBanner({ user, acting, demoReturn }: { user: ShellUser; acting: NonNullable<ShellDemo['acting']>; demoReturn: () => Promise<void> }) {
  const until = formatTime(new Date(acting.until), useDatePrefs());
  return (
    <div className="sticky top-0 z-30 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-500/30 bg-amber-50 px-4 py-2 text-sm text-amber-950 md:px-8 dark:bg-amber-950/40 dark:text-amber-100">
      <VenetianMask className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">Demo persona:</span> you are viewing as <span className="font-medium">{user.name ?? user.email}</span> ({roleName(user.role)}). Signed in as {acting.realName}; switches back automatically at {until}.
      </span>
      <form action={demoReturn}>
        <button className="inline-flex items-center gap-1.5 rounded-md border border-amber-600/30 bg-white/70 px-2.5 py-1 text-xs font-medium hover:bg-white dark:bg-white/10 dark:hover:bg-white/20"><Undo2 className="h-3.5 w-3.5" />Return to {acting.realName}</button>
      </form>
    </div>
  );
}

export function AppShell({ children, user, isAdmin, area, counts, initialCollapsed, initialFolded, version, logout, demo, demoReturn }: {
  children: React.ReactNode; user: ShellUser; isAdmin: boolean; area: ShellArea; counts: NavCounts;
  initialCollapsed: boolean; initialFolded: string[]; version: string; logout: () => Promise<void>;
  demo?: ShellDemo; demoReturn?: () => Promise<void>;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [folded, setFolded] = useState<string[]>(initialFolded);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{ from: string; to: string } | null>(null);
  const optimisticPath = pendingNav && pendingNav.from === pathname ? pendingNav.to : pathname;
  // Hidden features (Configuration → Features) leave the sidebar for everyone; clinician tools
  // (cohort, evaluation) are not shown to nurses.
  const clinician = user.role !== 'NURSE' && user.role !== 'PATIENT';
  const visible = (items: Item[]) => items.filter((i) => (!i.clinician || clinician) && !counts.hidden?.includes(i.href));
  const palette = useCommandPalette(area !== 'patient');
  const nav = groupsFor(area, counts);
  const top = visible(nav.top);
  const groups = nav.groups.map((g) => ({ ...g, items: visible(g.items) })).filter((g) => g.items.length);
  const isActive = (i: Item) => (i.exact ? optimisticPath === i.href : optimisticPath === i.href || optimisticPath.startsWith(`${i.href}/`));
  const isPending = (i: Item) => Boolean(pendingNav && pendingNav.from === pathname && pendingNav.to === i.href && pathname !== i.href);
  const toggleCollapsed = () => { setCollapsed(!collapsed); setCookie('clinical_sidebar_collapsed', String(!collapsed)); };
  const toggleGroup = (id: string) => {
    const next = folded.includes(id) ? folded.filter((g) => g !== id) : [...folded, id];
    setFolded(next);
    setCookie('clinical_sidebar_folded', next.join(','));
  };
  const c = collapsed && !mobileOpen; // the mobile drawer is always expanded
  const close = () => setMobileOpen(false);
  const navigateTo = (href: string) => {
    setMobileOpen(false);
    if (href !== pathname) setPendingNav({ from: pathname, to: href });
  };

  return (
    <div className="min-h-screen bg-page-surface">
      <div className={`fixed inset-0 z-40 bg-black/50 transition-opacity md:hidden ${mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={close} />
      <aside className={`fixed top-0 bottom-0 left-0 z-50 flex flex-col border-r border-border bg-card transition-all duration-300 ${c ? 'w-[52px]' : 'w-64'} ${mobileOpen ? 'visible translate-x-0' : 'invisible -translate-x-full md:visible md:translate-x-0'}`}>
        <div className={`flex h-16 items-center ${c ? 'justify-center px-2' : 'justify-between px-3'}`}>
          {!c && (
            <Link href={HOME[area]} className="flex items-center gap-2 overflow-hidden pl-1">
              <Logo size={28} className="shrink-0" />
              <span className="flex flex-col">
                <Wordmark className="text-base leading-4" />
                <span className={`mt-0.5 text-[10px] leading-3 font-medium ${area === 'admin' ? 'text-accent' : 'text-muted-foreground'}`}>{area === 'admin' ? 'Admin Area' : area === 'patient' ? 'Patient portal' : `v${version}`}</span>
              </span>
            </Link>
          )}
          <button onClick={toggleCollapsed} className="hidden rounded-md p-1.5 text-muted-foreground hover:bg-muted md:flex" aria-label={c ? 'Expand sidebar' : 'Collapse sidebar'}>
            {c ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
          <button onClick={close} className="rounded-md p-2 text-muted-foreground hover:bg-muted md:hidden" aria-label="Close menu"><X className="h-5 w-5" /></button>
        </div>
        {area !== 'patient' && (
          <div className="px-2 pb-1">
            <button onClick={palette.open} title={c ? 'Search (⌘K)' : undefined} className={`flex w-full items-center rounded-lg border border-border bg-background text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground ${c ? 'justify-center p-1.5' : 'gap-2 px-2.5 py-1.5'}`}>
              <Search className="h-4 w-4 shrink-0" />
              {!c && <><span className="flex-1 text-left">Search</span><kbd className="rounded border border-border bg-muted px-1.5 text-[10px] font-medium">⌘K</kbd></>}
            </button>
          </div>
        )}
        <nav className="flex-1 space-y-0.5 overflow-x-hidden overflow-y-auto px-2 py-2">
          {top.map((i) => <NavLink key={i.href} item={i} collapsed={c} active={isActive(i)} pending={isPending(i)} onNavigate={() => navigateTo(i.href)} />)}
          {groups.map((g) => {
            const isFolded = !c && folded.includes(g.id);
            const shown = g.items.filter((i) => !isFolded || isActive(i));
            const hidden = isFolded ? g.items.filter((i) => !isActive(i)).reduce((s, i) => s + (i.badge ?? 0), 0) : 0;
            return (
              <div key={g.id} role="group" aria-label={g.title} className="pt-3">
                {c ? <div className="mx-2 mb-1 border-t border-border" /> : (
                  <button onClick={() => toggleGroup(g.id)} aria-expanded={!isFolded} title={`${g.hint} · ${isFolded ? 'show' : 'hide'}`} className="flex w-full items-center gap-1 px-2 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground/70 uppercase transition-colors hover:text-foreground">
                    {g.title}
                    <Triangle aria-hidden className={`h-2 w-2 fill-current transition-transform ${isFolded ? 'rotate-180' : ''}`} />
                    <CountBadge n={hidden} />
                  </button>
                )}
                <div className="space-y-0.5">{shown.map((i) => <Fragment key={i.href}><NavLink item={i} collapsed={c} active={isActive(i)} pending={isPending(i)} onNavigate={() => navigateTo(i.href)} /></Fragment>)}</div>
              </div>
            );
          })}
          <div className="mx-1 my-3 border-t border-border" />
          {demo?.available && <NavLink item={{ href: '/demo', label: 'Demo personas', icon: VenetianMask }} collapsed={c} active={optimisticPath === '/demo'} pending={isPending({ href: '/demo', label: '', icon: VenetianMask })} onNavigate={() => navigateTo('/demo')} />}
          {area === 'admin'
            ? <NavLink item={{ href: '/today', label: 'Back to clinic', icon: ArrowLeft }} collapsed={c} active={false} onNavigate={() => navigateTo('/today')} />
            : isAdmin && <NavLink item={{ href: '/admin', label: 'Admin Area', icon: Shield }} collapsed={c} active={false} onNavigate={() => navigateTo('/admin')} />}
        </nav>
        <div><UserMenu user={user} collapsed={c} version={version} logout={logout} /></div>
      </aside>

      <div className={`min-h-screen transition-all duration-300 ${c ? 'md:pl-[52px]' : 'md:pl-64'}`}>
        <div className="sticky top-0 z-30 flex h-14 items-center border-b border-border bg-card px-4 md:hidden">
          <button onClick={() => setMobileOpen(true)} className="-ml-2 mr-3 p-2" aria-label="Open menu"><Menu className="h-6 w-6" /></button>
          <Logo size={24} /><Wordmark className="ml-2" />
          <Link href="/notifications" className="relative ml-auto p-2 text-muted-foreground" aria-label={`Notifications${counts.notifications ? ` (${counts.notifications} unread)` : ''}`}>
            <Bell className="h-5 w-5" />
            {counts.notifications > 0 && <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-primary" aria-hidden />}
          </Link>
        </div>
        {demo?.acting && demoReturn && <DemoBanner user={user} acting={demo.acting} demoReturn={demoReturn} />}
        <main className="max-w-[96rem] px-4 py-6 md:px-8">{children}</main>
      </div>
      {area !== 'patient' && <CommandPalette open={palette.isOpen} onOpenChange={palette.setOpen} />}
    </div>
  );
}
