'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import {
  Activity,
  BookOpen,
  ClipboardList,
  FlaskConical,
  LogOut,
  MessageSquareText,
  Scale,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { ThemePicker } from '@/components/theme-picker';

const NAV = [
  { href: '/worklist', label: 'Worklist', icon: ClipboardList },
  { href: '/patients', label: 'Patients', icon: Users },
  { href: '/rules', label: 'Rules Engine', icon: Scale },
  { href: '/knowledge', label: 'Knowledge Base', icon: BookOpen },
  { href: '/qa', label: 'Evidence Q&A', icon: MessageSquareText },
  { href: '/eval', label: 'Evaluation', icon: FlaskConical },
];

export function Sidebar({
  user,
  openRedCount,
  signOutAction,
}: {
  user: { name: string | null; email: string; role: string };
  openRedCount: number;
  signOutAction: () => Promise<void>;
}) {
  const pathname = usePathname();
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-card">
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-4">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Activity className="h-4 w-4" />
        </span>
        <div>
          <div className="text-sm font-semibold leading-tight">Savel Clinical</div>
          <div className="text-[11px] text-muted-foreground">RA Monitoring Prototype</div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={clsx(
                'flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                active ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4" />
                {item.label}
              </span>
              {item.href === '/worklist' && openRedCount > 0 && (
                <span className="rounded-full bg-red-500/15 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-red-700 dark:text-red-300">
                  {openRedCount}
                </span>
              )}
            </Link>
          );
        })}

        {user.role === 'ADMIN' && (
          <div className="pt-3">
            <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Governance</div>
            <Link
              href="/admin/audit"
              className={clsx(
                'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                pathname.startsWith('/admin') ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <ShieldCheck className="h-4 w-4" />
              Audit & Spend
            </Link>
          </div>
        )}
      </nav>

      <div className="space-y-3 border-t border-border p-3">
        <ThemePicker />
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground">{user.name ?? user.email}</div>
            <div className="truncate text-muted-foreground">{user.role}</div>
          </div>
          <form action={signOutAction}>
            <button type="submit" className="btn btn-ghost px-2 py-1 text-xs" title="Sign out">
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
