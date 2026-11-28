import Link from 'next/link';
import { getSetting } from '@/lib/settings';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'erena.fyi', description: 'Fact-checks and articles sourced to primary documents.', robots: { index: true, follow: true } };

/**
 * The public site exists only when an admin turns it on (Admin → Configuration → Publishing);
 * each page checks that (lib/public-site.ts). The directory-removal page is the exception, so
 * this layout shows no site navigation while the site is off.
 */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const [siteOn, communityOn] = await Promise.all([getSetting<boolean>('public.siteEnabled'), getSetting<boolean>('community.enabled')]);
  if (!siteOn) return <main className="mx-auto max-w-2xl px-4 py-12">{children}</main>;
  return (
    <div className="min-h-screen">
      <header className="border-b border-[var(--border)] bg-[var(--panel)]">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-4">
          <Link href="/p" className="flex items-center gap-2 font-semibold">
            <svg width="22" height="22" viewBox="0 0 28 28" aria-hidden><path d="M2 4 L26 14 L2 24 Z" fill="var(--flag-red)" /><path d="M2 4 L26 14 L26 4 Z" fill="var(--color-brand)" /><path d="M2 24 L26 14 L26 24 Z" fill="var(--flag-blue)" /></svg>
            erena.fyi
          </Link>
          <nav className="muted flex flex-wrap gap-4 text-sm">
            <Link href="/p">Fact-checks</Link>
            <Link href="/p/articles">Articles</Link>
            <Link href="/p/about">Why we exist</Link>
            <Link href="/p/methodology">Methodology</Link>
            <Link href="/p/corrections">Corrections</Link>
            {communityOn && <Link href="/p/community">Community</Link>}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
      <footer className="muted mx-auto max-w-4xl px-4 pb-10 text-xs">Every factual claim links to its source. Found an error? Corrections are logged publicly.</footer>
    </div>
  );
}
