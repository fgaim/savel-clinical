import { currentDatePrefs, demoShell, requireAuth, hasRole } from '@/lib/require-auth';
import { shellState } from '@/lib/shell';
import { AppShell } from '@/components/layout/sidebar';
import { logout, returnFromPersona } from '@/app/actions';
import { DatePrefsProvider } from '@/components/when';

export const dynamic = 'force-dynamic';

/** Account pages (Settings) for everyone: shown inside the patient portal or the clinic, by role. */
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth('ANY');
  const [s, prefs, demo] = await Promise.all([shellState(user.id), currentDatePrefs(), demoShell()]);
  return (
    <DatePrefsProvider prefs={prefs}>
    <AppShell user={{ name: user.name, email: user.email, role: user.role, image: user.image, title: user.title }} isAdmin={hasRole(user.role, 'ADMIN')} area={user.role === 'PATIENT' ? 'patient' : 'app'} counts={s.counts} initialCollapsed={s.collapsed} initialFolded={s.folded} version={s.version} logout={logout} demo={demo} demoReturn={returnFromPersona}>
      {children}
    </AppShell>
    </DatePrefsProvider>
  );
}
