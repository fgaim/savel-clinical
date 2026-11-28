import { requireAuth } from '@/lib/require-auth';
import { signOut } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { Sidebar } from '@/components/layout/sidebar';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth('CLINICIAN');
  const openRedCount = await prisma.clinicalFlag.count({
    where: { status: 'OPEN', severity: 'RED' },
  });

  async function handleSignOut() {
    'use server';
    await signOut({ redirectTo: '/login' });
  }

  return (
    <div className="flex min-h-[calc(100vh-2.25rem)] bg-[var(--page-surface)]">
      <Sidebar user={user} openRedCount={openRedCount} signOutAction={handleSignOut} />
      <main className="min-w-0 flex-1 overflow-x-hidden p-6 lg:p-8">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
