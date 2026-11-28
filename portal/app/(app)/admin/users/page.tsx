import bcrypt from 'bcryptjs';
import { revalidatePath } from 'next/cache';
import { UserPlus, Users } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { Badge, PageHeader, SectionPanel } from '@/components/ui';
import type { Role, UserStatus } from '@/generated/prisma/client';

export default async function AdminUsersPage() {
  const me = await requireAuth('ADMIN');
  const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });

  async function createUser(formData: FormData) {
    'use server';
    const admin = await requireAuth('ADMIN');
    const email = String(formData.get('email') ?? '').trim().toLowerCase();
    const name = String(formData.get('name') ?? '').trim() || null;
    const password = String(formData.get('password') ?? '');
    const role = (String(formData.get('role') ?? 'CLINICIAN') === 'ADMIN' ? 'ADMIN' : 'CLINICIAN') as Role;
    if (!email || password.length < 8) return;
    const hash = await bcrypt.hash(password, 10);
    const created = await prisma.user.create({ data: { email, name, passwordHash: hash, role, status: 'ACTIVE' } });
    await audit(admin.id, 'user.create', `user:${created.id}`, { email, role });
    revalidatePath('/admin/users');
  }

  async function toggleStatus(formData: FormData) {
    'use server';
    const admin = await requireAuth('ADMIN');
    const id = String(formData.get('id'));
    const next = String(formData.get('status')) as UserStatus;
    if (id === admin.id) return;
    await prisma.user.update({ where: { id }, data: { status: next } });
    await audit(admin.id, 'user.status', `user:${id}`, { status: next });
    revalidatePath('/admin/users');
  }

  async function changeRole(formData: FormData) {
    'use server';
    const admin = await requireAuth('ADMIN');
    const id = String(formData.get('id'));
    const role = String(formData.get('role')) as Role;
    if (id === admin.id) return;
    await prisma.user.update({ where: { id }, data: { role } });
    await audit(admin.id, 'user.role', `user:${id}`, { role });
    revalidatePath('/admin/users');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Users' }]}
        title="Users & Access Control"
        subtitle="Manage Clinician and Admin accounts. Every change is recorded in the append-only audit log."
      />

      <SectionPanel icon={UserPlus} title="Add Account">
        <form action={createUser} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input name="name" placeholder="Full name" className="input" />
          <input name="email" type="email" required placeholder="user@clinical.savel.ai" className="input" />
          <input name="password" type="password" required minLength={8} placeholder="Password (min 8 chars)" className="input" />
          <select name="role" defaultValue="CLINICIAN" className="input">
            <option value="CLINICIAN">Clinician</option>
            <option value="ADMIN">Admin</option>
          </select>
          <button type="submit" className="btn btn-primary">Create User</button>
        </form>
      </SectionPanel>

      <SectionPanel icon={Users} title={`Accounts (${users.length})`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">User</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Last Login</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 pr-4">
                    <div className="font-medium">{u.name ?? u.email}</div>
                    <div className="text-xs text-muted-foreground">{u.email}</div>
                  </td>
                  <td className="py-3 pr-4">
                    <Badge cls={u.role === 'ADMIN' ? 'bg-accent/15 text-accent' : 'bg-secondary text-secondary-foreground'}>{u.role}</Badge>
                  </td>
                  <td className="py-3 pr-4">
                    <Badge cls={u.status === 'ACTIVE' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/15 text-red-700'}>{u.status}</Badge>
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                    {u.lastLoginAt ? u.lastLoginAt.toISOString().slice(0, 16).replace('T', ' ') : 'never'}
                  </td>
                  <td className="py-3 text-right">
                    {u.id === me.id ? (
                      <span className="text-xs text-muted-foreground">Current user</span>
                    ) : (
                      <div className="flex justify-end gap-1.5">
                        <form action={changeRole}>
                          <input type="hidden" name="id" value={u.id} />
                          <input type="hidden" name="role" value={u.role === 'ADMIN' ? 'CLINICIAN' : 'ADMIN'} />
                          <button type="submit" className="btn px-2 py-1 text-xs">
                            Make {u.role === 'ADMIN' ? 'Clinician' : 'Admin'}
                          </button>
                        </form>
                        <form action={toggleStatus}>
                          <input type="hidden" name="id" value={u.id} />
                          <input type="hidden" name="status" value={u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'} />
                          <button type="submit" className="btn px-2 py-1 text-xs">
                            {u.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                          </button>
                        </form>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionPanel>
    </div>
  );
}
