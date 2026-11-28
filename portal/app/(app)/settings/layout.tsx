import { Settings, UserRound, Palette, ShieldCheck, Bell, Bot } from 'lucide-react';
import { SectionShell } from '@/components/section-nav';
import { hasRole, requireAuth } from '@/lib/require-auth';

const NAV = [
  { href: '/settings/profile', label: 'Profile', icon: <UserRound /> },
  { href: '/settings/appearance', label: 'Appearance', icon: <Palette /> },
  { href: '/settings/security', label: 'Security', icon: <ShieldCheck /> },
  { href: '/settings/notifications', label: 'Notifications', icon: <Bell /> },
];

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth();
  const items = hasRole(user.role, 'EDITOR') ? [...NAV, { href: '/settings/ai-assistant', label: 'AI assistant', icon: <Bot /> }] : NAV;
  return (
    <SectionShell title="Settings" subtitle="Your account, how erena looks, and how you sign in." icon={<Settings />} items={items} label="Settings sections">
      <div className="max-w-3xl space-y-6">{children}</div>
    </SectionShell>
  );
}
