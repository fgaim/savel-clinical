import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { RolesMatrix, YourRole } from '@/components/roles-matrix';

/** Admins see every role's permissions; members see their own role and who to ask for more. */
export default async function RolesGuide() {
  const user = await requireAuth('NURSE');
  if (hasRole(user.role, 'ADMIN')) {
    return (
      <article className="panel p-6 md:p-8">
        <h1 className="text-xl font-semibold">Roles and permissions</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">Four staff roles, each including everything the one before it can do, and the patient role, which only reaches the patient portal. Change a person&apos;s role on their page under Admin → People.</p>
        <RolesMatrix />
      </article>
    );
  }
  const people = await prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['CLINICAL_LEAD', 'ADMIN'] }, passwordHash: { not: null } }, select: { name: true, email: true, role: true }, orderBy: { name: 'asc' } });
  const names = (role: 'CLINICAL_LEAD' | 'ADMIN') => people.filter((p) => p.role === role).map((p) => p.name ?? p.email.split('@')[0]).slice(0, 4);
  return (
    <article className="panel p-6 md:p-8">
      <h1 className="mb-5 text-xl font-semibold">Your role</h1>
      <YourRole role={user.role} leads={names('CLINICAL_LEAD')} admins={names('ADMIN')} />
    </article>
  );
}
