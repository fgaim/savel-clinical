import { currentDatePrefs, requireAuth } from '@/lib/require-auth';
import { shellState } from '@/lib/shell';
import { AppShell } from '@/components/layout/sidebar';
import { logout } from '@/app/actions';
import { DatePrefsProvider } from '@/components/when';

export const dynamic = 'force-dynamic';

/** Patient portal: a person's own record. Staff are sent to the clinic. */
export default async function PatientLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth('PATIENT');
  const [s, prefs] = await Promise.all([shellState(user.id), currentDatePrefs()]);
  return (
    <DatePrefsProvider prefs={prefs}>
    <AppShell user={{ name: user.name, email: user.email, role: user.role, image: user.image, title: null }} isAdmin={false} area="patient" counts={s.counts} initialCollapsed={s.collapsed} initialFolded={s.folded} version={s.version} logout={logout}>
      {children}
    </AppShell>
    </DatePrefsProvider>
  );
}
