import { LifeBuoy, Flag, BookOpenText, Scale, UsersRound, Bot } from 'lucide-react';
import { SectionShell } from '@/components/section-nav';
import { requireAuth, hasRole } from '@/lib/require-auth';

const NAV = [
  { href: '/guide/why', label: 'Why erena.fyi', icon: <Flag /> },
  { href: '/guide/handbook', label: 'Handbook', icon: <BookOpenText /> },
  { href: '/guide/standards', label: 'Editorial standards', icon: <Scale /> },
];

export default async function GuideLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth();
  const editor = hasRole(user.role, 'EDITOR');
  const items = [...NAV, ...(editor ? [{ href: '/guide/ai-assistant', label: 'Your AI assistant', icon: <Bot /> }] : []), { href: '/guide/roles', label: hasRole(user.role, 'ADMIN') ? 'Roles and permissions' : 'Your role', icon: <UsersRound /> }];
  return (
    <SectionShell title="Guide" subtitle="Why we do this, how we work, and the standards we hold ourselves to." icon={<LifeBuoy />} items={items} label="Guide pages">
      {children}
    </SectionShell>
  );
}
