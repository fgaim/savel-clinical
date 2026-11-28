'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export type SectionNavItem = { href: string; label: string; icon: React.ReactNode };

/**
 * Sub-page rail (Savel's settings nav): a sticky column on desktop, a scrollable chip row on
 * narrow screens. Each entry is its own route, so a section is linkable and the page stays short.
 */
export function SectionNav({ items, label }: { items: SectionNavItem[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="lg:w-56 lg:shrink-0">
      <ul className="flex gap-1 overflow-x-auto pb-2 lg:sticky lg:top-6 lg:flex-col lg:overflow-visible lg:pb-0">
        {items.map((i) => {
          const on = pathname === i.href || pathname.startsWith(`${i.href}/`);
          return (
            <li key={i.href} className="shrink-0">
              <Link
                href={i.href}
                aria-current={on ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0 ${on ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`}
              >
                {i.icon}
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Shared chrome for an area made of sub-pages: title row, rail, content. */
export function SectionShell({ title, subtitle, icon, items, label, children }: { title: string; subtitle?: string; icon?: React.ReactNode; items: SectionNavItem[]; label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-6 flex items-start gap-3">
        {icon && <span className="mt-0.5 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary [&_svg]:h-5 [&_svg]:w-5">{icon}</span>}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      <div className="flex flex-col gap-6 lg:flex-row">
        <SectionNav items={items} label={label} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
