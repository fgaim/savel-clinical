import Link from 'next/link';
import { ChevronRight, Search, Users as UsersIcon, UserPlus, Scale } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { createUser } from '@/app/actions';
import { Badge, PageHeader, Pagination, pageParam, timeAgo, urlWith } from '@/components/ui';
import { Avatar } from '@/components/avatar';
import { Toast } from '@/components/toast';
import { ROLES, roleLabel } from '@/lib/roles';
import type { Prisma } from '@/generated/prisma/client';
import { userState, STATUS_BADGE } from '@/lib/user-state';
import { AutoForm } from '@/components/auto-form';
import { UsersTable } from '@/components/tables/admin-tables';
import { tableParams, tableView } from '@/lib/table';


export default async function Users({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string; size?: string; error?: string; saved?: string; sort?: string; dir?: string }> }) {
  const [sp] = await Promise.all([searchParams, requireAuth('ADMIN')]);
  const t = tableParams(sp, ['name', 'role', 'status', 'last']);
  const q = sp.q?.trim();
  const where: Prisma.UserWhereInput = {
    ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }] } : {}),
    ...(sp.status === 'active' ? { status: 'ACTIVE', passwordHash: { not: null } } : sp.status === 'invited' ? { status: 'ACTIVE', passwordHash: null } : sp.status === 'deactivated' ? { status: 'DISABLED' } : {}),
  };
  const [users, total, view] = await Promise.all([
    prisma.user.findMany({ where, orderBy: t.sort?.id === 'name' ? [{ name: { sort: t.dir, nulls: 'last' } }, { email: t.dir }] : t.sort?.id === 'role' ? [{ role: t.dir }, { name: 'asc' }] : t.sort?.id === 'status' ? [{ status: t.dir }, { name: 'asc' }] : t.sort?.id === 'last' ? [{ lastLoginAt: { sort: t.dir, nulls: 'last' } }] : [{ status: 'asc' }, { name: 'asc' }, { email: 'asc' }], take: t.size, skip: t.skip }),
    prisma.user.count({ where }),
    tableView('users'),
  ]);
  return (
    <>
      <PageHeader title="Users" subtitle="Invite-only. Invitees set their own password through a one-time link." icon={UsersIcon} />
      {sp.error === 'exists' && <Toast variant="error">A user with that email already exists.</Toast>}
      {sp.saved === 'deleted' && <Toast>Invite deleted.</Toast>}

      <section className="panel mb-4 p-4">
        <h2 className="mb-3 flex items-center gap-2 font-medium"><UserPlus className="h-4 w-4 text-primary" />Invite someone</h2>
        <form action={createUser} className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto]">
          <input className="input" name="email" type="email" required placeholder="Email" aria-label="Email" />
          <input className="input" name="name" placeholder="Name (optional)" aria-label="Name" />
          <select className="input" name="role" defaultValue="CLINICIAN" aria-label="Role">{ROLES.filter((r) => r.role !== 'PATIENT').map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}</select>
          <button className="btn btn-primary">Invite</button>
          <label className="muted flex items-center gap-2 text-xs md:col-span-4"><input type="checkbox" name="sendEmail" value="1" defaultChecked /> Email them the link (otherwise copy it from their page)</label>
        </form>
      </section>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <AutoForm action="/admin/users" className="relative min-w-0 flex-1 sm:max-w-xs">
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input className="input pl-9" type="search" name="q" defaultValue={q} placeholder="Search name or email" aria-label="Search users" />
        </AutoForm>
        <div className="flex gap-1">
          {[['', 'All'], ['active', 'Active'], ['invited', 'Invited'], ['deactivated', 'Deactivated']].map(([v, label]) => (
            <Link key={v} href={urlWith('/admin/users', { q, status: v || undefined })} className={`rounded-lg px-3 py-1.5 text-sm ${(sp.status ?? '') === v ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{label}</Link>
          ))}
        </div>
        <Link href="/guide/roles" className="ml-auto inline-flex items-center gap-1.5 text-sm text-primary hover:underline"><Scale className="h-4 w-4" />Roles and permissions</Link>
      </div>

      <UsersTable total={total} page={t.page} pageSize={t.size} sort={t.sort} view={view}
        rows={users.map((u) => { const st = userState(u); return { id: u.id, name: u.name, email: u.email, image: u.image, role: roleLabel(u.role), state: st, stateCls: STATUS_BADGE[st], mfa: u.mfaEnabled, last: u.lastLoginAt ? timeAgo(u.lastLoginAt) : null }; })} />
    </>
  );
}
