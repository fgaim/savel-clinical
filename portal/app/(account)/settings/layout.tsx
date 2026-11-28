import { Settings, UserRound, Palette, ShieldCheck, Bell } from 'lucide-react';
import { SectionShell } from '@/components/section-nav';
import { requireAuth } from '@/lib/require-auth';

const NAV = [
  { href: '/settings/profile', label: 'Profile', icon: <UserRound /> },
  { href: '/settings/appearance', label: 'Appearance', icon: <Palette /> },
  { href: '/settings/security', label: 'Security', icon: <ShieldCheck /> },
  { href: '/settings/notifications', label: 'Notifications', icon: <Bell /> },
];

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth('ANY');
  // Patients have no in-app notifications or clinic briefs.
  const items = user.role === 'PATIENT' ? NAV.filter((n) => n.href !== '/settings/notifications') : NAV;
  return (
    <SectionShell title="Settings" subtitle="Your account, how Savel Clinical looks, and how you sign in." icon={<Settings />} items={items} label="Settings sections">
      <div className="max-w-3xl space-y-6">{children}</div>
    </SectionShell>
  );
}
