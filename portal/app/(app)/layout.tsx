import { currentDatePrefs, demoShell, requireAuth, hasRole } from '@/lib/require-auth';
import { shellState } from '@/lib/shell';
import { AppShell } from '@/components/layout/sidebar';
import { logout, returnFromPersona } from '@/app/actions';
import { DatePrefsProvider } from '@/components/when';

export const dynamic = 'force-dynamic';

/** Staff area: nurses, clinicians, clinical leads and admins. Patients are sent to their portal. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth('NURSE');
  const [s, prefs, demo] = await Promise.all([shellState(user.id), currentDatePrefs(), demoShell()]);
  return (
    <DatePrefsProvider prefs={prefs}>
    <AppShell user={{ name: user.name, email: user.email, role: user.role, image: user.image, title: user.title }} isAdmin={hasRole(user.role, 'ADMIN')} area="app" counts={s.counts} initialCollapsed={s.collapsed} initialFolded={s.folded} version={s.version} logout={logout} demo={demo} demoReturn={returnFromPersona}>
      {children}
    </AppShell>
    </DatePrefsProvider>
  );
}
