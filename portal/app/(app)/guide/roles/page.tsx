import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { RolesMatrix, YourRole } from '@/components/roles-matrix';

/** Admins see every role's permissions; members see their own role and who to ask for more. */
export default async function RolesGuide() {
  const user = await requireAuth();
  if (hasRole(user.role, 'ADMIN')) {
    return (
      <article className="panel p-6 md:p-8">
        <h1 className="text-xl font-semibold">Roles and permissions</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">Three roles, each including everything the one before it can do. Change a member&apos;s role on their page under Admin → Users.</p>
        <RolesMatrix />
      </article>
    );
  }
  const people = await prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['EDITOR', 'ADMIN'] }, passwordHash: { not: null } }, select: { name: true, email: true, role: true }, orderBy: { name: 'asc' } });
  const names = (role: 'EDITOR' | 'ADMIN') => people.filter((p) => (role === 'EDITOR' ? true : p.role === 'ADMIN')).map((p) => p.name ?? p.email.split('@')[0]).slice(0, 4);
  return (
    <article className="panel p-6 md:p-8">
      <h1 className="mb-5 text-xl font-semibold">Your role</h1>
      <YourRole role={user.role} editors={names('EDITOR')} admins={names('ADMIN')} />
    </article>
  );
}
