'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useRef, useEffect, Fragment } from 'react';
import {
  LayoutDashboard, MessageSquareWarning, Flag, Megaphone, FilePenLine, Rss, Quote, TrendingUp, Share2, Users,
  BookOpen, ClipboardPlus, Eye, Newspaper, BadgeCheck, HeartHandshake, Shield, PanelLeftClose, PanelLeftOpen, X, Menu,
  Settings, LogOut, ChevronUp, Triangle, UserRound, LifeBuoy, SlidersHorizontal, Database, Gauge, ScrollText, FileText, FlaskConical, ArrowLeft, Globe,
  Bell, Bookmark, MessageSquareText, MessagesSquare, CalendarClock, History, Mail, Activity, type LucideIcon,
} from 'lucide-react';
import { ThemeMenu } from '@/components/theme-picker';
import { Logo, Wordmark } from '@/components/logo';
import { Avatar } from '@/components/avatar';

/** `hidden`: sidebar hrefs an admin hid from members (Configuration → Features). */
export type NavCounts = { notifications: number; rebut: number; flag: number; amplify: number; drafts: number; entities: number; community: number; publicSite: boolean; communityOn: boolean; hidden: string[] };
export type ShellUser = { name: string | null; email: string; role: string; image: string | null };

type Item = { href: string; label: string; icon: LucideIcon; badge?: number; exact?: boolean; editor?: boolean };
type Group = { id: string; title: string; hint: string; items: Item[] };

function groupsFor(area: 'app' | 'admin', c: NavCounts): { top: Item[]; groups: Group[] } {
  if (area === 'admin') {
    return {
      top: [
        { href: '/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true },
        { href: '/admin/users', label: 'Users', icon: Users },
        { href: '/admin/subscribers', label: 'Subscribers', icon: Mail },
        ...(c.communityOn ? [{ href: '/admin/community', label: 'Community', icon: HeartHandshake, badge: c.community }] : []),
      ],
      groups: [
        { id: 'adm-quality', title: 'Quality & cost', hint: 'How well it works', items: [
          { href: '/admin/spend', label: 'LLM spend', icon: Gauge },
          { href: '/admin/eval', label: 'Evaluation', icon: FlaskConical },
          { href: '/admin/audit', label: 'Audit log', icon: ScrollText },
        ] },
        { id: 'adm-platform', title: 'Platform', hint: 'How erena runs', items: [
          { href: '/admin/sources', label: 'Sources', icon: Database },
          { href: '/admin/bootstrap', label: 'Bootstrap', icon: History },
          { href: '/admin/jobs', label: 'Background jobs', icon: Activity },
          { href: '/admin/schedules', label: 'Schedules', icon: CalendarClock },
          { href: '/admin/prompts', label: 'Prompts', icon: MessageSquareText },
          { href: '/admin/config', label: 'Configuration', icon: SlidersHorizontal },
        ] },
      ],
    };
  }
  return {
    top: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
      { href: '/briefs', label: 'Situation Briefs', icon: Newspaper },
      { href: '/articles', label: 'Articles', icon: FileText },
      { href: '/feed', label: 'Live Feed', icon: Rss },
      // { href: '/capture', label: 'Add a post', icon: ClipboardPlus },
      { href: '/bookmarks', label: 'Bookmarks', icon: Bookmark },
      { href: '/chat', label: 'Warsay', icon: MessagesSquare },
    ],
    groups: [
      { id: 'respond', title: 'Respond', hint: 'What the team acts on', items: [
        { href: '/queue/rebut', label: 'Rebut', icon: MessageSquareWarning, badge: c.rebut },
        { href: '/queue/flag', label: 'Flag', icon: Flag, badge: c.flag },
        { href: '/queue/amplify', label: 'Amplify', icon: Megaphone, badge: c.amplify },
        { href: '/drafts', label: 'Drafts', icon: FilePenLine, badge: c.drafts },
      ] },
      { id: 'monitor', title: 'Monitor', hint: 'What is being said', items: [
        { href: '/claims', label: 'Claims', icon: Quote },
        { href: '/narratives', label: 'Narratives', icon: TrendingUp },
        { href: '/network', label: 'Networks', icon: Share2 },
        { href: '/entities', label: 'Actors', icon: Users, badge: c.entities },
        { href: '/watch', label: 'Watch', icon: Eye },
        { href: '/subscribers', label: 'Subscribers', icon: Mail, editor: true },
      ] },
      { id: 'evidence', title: 'Evidence', hint: 'What and who we rely on', items: [
        { href: '/knowledge', label: 'Knowledge base', icon: BookOpen },
        ...(c.communityOn ? [{ href: '/community', label: 'Community', icon: HeartHandshake }] : []),
      ] },
      // erena is not an outlet: members post approved drafts elsewhere. The optional public site
      // (off by default) and its fact-checks appear only when an admin turns it on.
      ...(c.publicSite ? [{ id: 'publish', title: 'Public site', hint: 'Fact-checks published on erena.fyi', items: [
        { href: '/publications', label: 'Fact-checks', icon: BadgeCheck },
        { href: '/p', label: 'Public site', icon: Globe },
      ] }] : []),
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
              <span className="block text-[10px] text-muted-foreground capitalize">{user.role.toLowerCase()}</span>
            </span>
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          </>
        )}
      </button>
      {open && (
        <div className={`absolute bottom-full left-2 z-50 mb-1 ${collapsed ? 'w-64' : 'w-[calc(100%-1rem)]'} overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg`}>
          <div className="border-b border-border px-3 py-2 text-xs text-muted-foreground">
            <div className="truncate">{user.email}</div>
            <div className="mt-0.5 text-[10px] tabular-nums opacity-80" title="Platform version">erena.fyi v{version}</div>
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
export function AppShell({ children, user, isAdmin, area, counts, initialCollapsed, initialFolded, version, logout }: {
  children: React.ReactNode; user: ShellUser; isAdmin: boolean; area: 'app' | 'admin'; counts: NavCounts;
  initialCollapsed: boolean; initialFolded: string[]; version: string; logout: () => Promise<void>;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [folded, setFolded] = useState<string[]>(initialFolded);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{ from: string; to: string } | null>(null);
  const optimisticPath = pendingNav && pendingNav.from === pathname ? pendingNav.to : pathname;
  // Hidden features (Configuration → Features) leave the sidebar for everyone; editor tools
  // show for editors and admins only.
  const editor = user.role === 'EDITOR' || user.role === 'ADMIN';
  const visible = (items: Item[]) => items.filter((i) => (!i.editor || editor) && !counts.hidden?.includes(i.href));
  const nav = groupsFor(area, counts);
  const top = visible(nav.top);
  const groups = nav.groups.map((g) => ({ ...g, items: visible(g.items) })).filter((g) => g.items.length);
  const isActive = (i: Item) => (i.exact ? optimisticPath === i.href : optimisticPath === i.href || optimisticPath.startsWith(`${i.href}/`));
  const isPending = (i: Item) => Boolean(pendingNav && pendingNav.from === pathname && pendingNav.to === i.href && pathname !== i.href);
  const toggleCollapsed = () => { setCollapsed(!collapsed); setCookie('erena_sidebar_collapsed', String(!collapsed)); };
  const toggleGroup = (id: string) => {
    const next = folded.includes(id) ? folded.filter((g) => g !== id) : [...folded, id];
    setFolded(next);
    setCookie('erena_sidebar_folded', next.join(','));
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
            <Link href={area === 'admin' ? '/admin' : '/dashboard'} className="flex items-center gap-2 overflow-hidden pl-1">
              {/* The mark's ring is 40 of its 48 units: at 28 px it is 23 px tall, the same as the ink of
                  the two text lines (cap of "erena.fyi" to the foot of the subtitle), and both are centred. */}
              <Logo size={28} className="shrink-0" />
              <span className="flex flex-col">
                <Wordmark className="text-base leading-4" />
                <span className={`mt-0.5 text-[10px] leading-3 font-medium ${area === 'admin' ? 'text-accent' : 'text-muted-foreground'}`}>{area === 'admin' ? 'Admin Area' : `v${version}`}</span>
              </span>
            </Link>
          )}
          <button onClick={toggleCollapsed} className="hidden rounded-md p-1.5 text-muted-foreground hover:bg-muted md:flex" aria-label={c ? 'Expand sidebar' : 'Collapse sidebar'}>
            {c ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
          <button onClick={close} className="rounded-md p-2 text-muted-foreground hover:bg-muted md:hidden" aria-label="Close menu"><X className="h-5 w-5" /></button>
        </div>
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
          {area === 'admin'
            ? <NavLink item={{ href: '/dashboard', label: 'Back to Portal', icon: ArrowLeft }} collapsed={c} active={false} onNavigate={() => navigateTo('/dashboard')} />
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
        <main className="max-w-[96rem] px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
