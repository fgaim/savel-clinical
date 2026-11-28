import { hasRole, requireAuth } from '@/lib/require-auth';
import { signOut } from '@/lib/auth';
import { shellState } from '@/lib/shell';
import { AppShell } from '@/components/layout/sidebar';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth('CLINICIAN');
  const s = await shellState();

  async function handleSignOut() {
    'use server';
    await signOut({ redirectTo: '/login' });
  }

  return (
    <AppShell
      user={{ name: user.name, email: user.email, role: user.role }}
      isAdmin={hasRole(user.role, 'ADMIN')}
      area="app"
      counts={s.counts}
      initialCollapsed={s.collapsed}
      initialFolded={s.folded}
      version={s.version}
      logout={handleSignOut}
    >
      {children}
    </AppShell>
  );
}
