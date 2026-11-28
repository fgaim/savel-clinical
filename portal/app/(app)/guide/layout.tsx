import { LifeBuoy, HeartPulse, BookOpenText, ShieldCheck, UsersRound, MessagesSquare } from 'lucide-react';
import { SectionShell } from '@/components/section-nav';
import { requireAuth, hasRole } from '@/lib/require-auth';

const NAV = [
  { href: '/guide/why', label: 'Why Savel Clinical', icon: <HeartPulse /> },
  { href: '/guide/handbook', label: 'How it works', icon: <BookOpenText /> },
  { href: '/guide/safety', label: 'Safety and trust', icon: <ShieldCheck /> },
  { href: '/guide/assistant', label: 'The assistant', icon: <MessagesSquare /> },
];

export default async function GuideLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth('NURSE');
  const items = [...NAV, { href: '/guide/roles', label: hasRole(user.role, 'ADMIN') ? 'Roles and permissions' : 'Your role', icon: <UsersRound /> }];
  return (
    <SectionShell title="Guide" subtitle="What Savel Clinical is for, how flags are made, and the principles that keep it trustworthy." icon={<LifeBuoy />} items={items} label="Guide pages">
      {children}
    </SectionShell>
  );
}
