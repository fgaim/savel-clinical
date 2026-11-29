import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader, Pagination, pageParam, urlWith, ListSearch } from '@/components/ui';
import type { Prisma } from '@/generated/prisma/client';
import { When } from '@/components/when';

export default async function Audit({ searchParams }: { searchParams: Promise<{ page?: string; actor?: string; q?: string }> }) {
  const sp = await searchParams;
  const page = pageParam(sp.page);
  await requireAuth('ADMIN');
  const q = sp.q?.trim();
  const where: Prisma.AuditLogWhereInput = { ...(sp.actor ? { actorId: sp.actor } : {}), ...(q ? { OR: [{ action: { contains: q, mode: 'insensitive' } }, { target: { contains: q, mode: 'insensitive' } }, { actor: { email: { contains: q, mode: 'insensitive' } } }] } : {}) };
  const [rows, total, actor] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { at: 'desc' }, take: 50, skip: (page - 1) * 50, include: { actor: { select: { email: true } } } }),
    prisma.auditLog.count({ where }),
    sp.actor ? prisma.user.findUnique({ where: { id: sp.actor }, select: { name: true, email: true } }) : null,
  ]);
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every flag review, record change, rule decision, sign-in and admin change. Append-only." />
      <div className="mb-3 flex justify-end"><ListSearch action="/admin/audit" q={q} placeholder="Search action, target or person" keep={{ actor: sp.actor }} /></div>
      {actor && <p className="mb-3 text-sm">Entries by <span className="font-medium">{actor.name ?? actor.email}</span> · <a className="text-primary hover:underline" href="/admin/audit">everyone</a></p>}
      <div className="panel overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="label text-left"><tr className="border-b border-[var(--border)]"><th className="p-3">When (UTC)</th><th className="p-3">Who</th><th className="p-3">Action</th><th className="p-3">Target</th><th className="p-3">Details</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-[var(--border)] align-top last:border-0">
                <td className="p-3 text-xs whitespace-nowrap"><When date={r.at} time seconds /></td>
                <td className="p-3 text-xs">{r.actor?.email ?? 'system'}</td>
                <td className="p-3 text-xs font-medium">{r.action}</td>
                <td className="muted p-3 text-xs">{r.target}</td>
                <td className="muted p-3 font-mono text-xs break-all">{r.payload ? JSON.stringify(r.payload) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pageSize={50} total={total} href={(p) => urlWith('/admin/audit', { actor: sp.actor, q, page: p })} />
    </>
  );
}
