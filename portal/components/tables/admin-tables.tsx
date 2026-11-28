'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { runSourceNow, toggleSource, bulkSources } from '@/app/actions';
import { Avatar } from '@/components/avatar';
import { DataTable, type Column, type TableView } from '@/components/data-table';

type Common = { total: number; page: number; pageSize: number; sort: { id: string; desc: boolean } | null; view: TableView; toolbar?: React.ReactNode };
const pill = (label: string, cls: string, title?: string) => <span title={title} className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>;
const right = (v: number | string) => <div className="text-right tabular-nums">{v}</div>;

// ------------------------------------------------------------------ sources
export type SourceRow = { id: string; name: string; category: string; kind: string; tier: number; every: string; lastRun: string; lastCount: number; items: number; health: { label: string; cls: string; title?: string }; enabled: boolean };

export function SourcesTable({ rows, admin, filters, back, ...c }: Common & { rows: SourceRow[]; admin: boolean; filters: Record<string, string | undefined>; back: string }) {
  const columns: Column<SourceRow>[] = [
    { id: 'name', accessorKey: 'name', header: 'Source', size: 230, enableHiding: false, cell: ({ row: { original: s } }) => <div className={`min-w-0 ${s.enabled ? '' : 'opacity-50'}`}><Link href={`/admin/sources/${s.id}`} className="block truncate font-medium hover:text-primary">{s.name}</Link><div className="muted truncate text-xs">{s.id} · {s.category}</div></div> },
    { id: 'kind', accessorKey: 'kind', header: 'Kind', size: 90, cell: ({ row }) => <span className="text-xs">{row.original.kind}</span> },
    { id: 'tier', accessorKey: 'tier', header: 'Tier', size: 60, cell: ({ row }) => <span className="text-xs">{row.original.tier}</span> },
    { id: 'every', accessorKey: 'every', header: 'Every', size: 70, cell: ({ row }) => <span className="text-xs">{row.original.every}</span> },
    { id: 'run', accessorKey: 'lastRun', header: 'Last run', size: 100, cell: ({ row }) => <span className="text-xs whitespace-nowrap">{row.original.lastRun}</span> },
    { id: 'count', accessorKey: 'lastCount', header: 'Found', size: 85, meta: { align: 'right' }, cell: ({ row }) => right(row.original.lastCount) },
    { id: 'items', accessorKey: 'items', header: 'Items', size: 80, meta: { align: 'right' }, cell: ({ row }) => right(row.original.items) },
    { id: 'health', accessorKey: 'health', header: 'Health', size: 100, cell: ({ row }) => pill(row.original.health.label, row.original.health.cls, row.original.health.title) },
    { id: 'actions', header: '', size: 170, enableSorting: false, enableHiding: false, enableResizing: false,
      cell: ({ row: { original: s } }) => (
        <div className="flex justify-end gap-1">
          <form action={runSourceNow}><input type="hidden" name="id" value={s.id} /><button className="btn h-7 px-2 text-xs" disabled={!s.enabled}>Run</button></form>
          {admin && <form action={toggleSource}><input type="hidden" name="id" value={s.id} /><button className="btn h-7 px-2 text-xs">{s.enabled ? 'Turn off' : 'Turn on'}</button></form>}
        </div>
      ) },
  ];
  return (
    <DataTable id="sources" columns={columns} data={rows} getRowId={(r) => r.id} {...c} pin="name" empty="No sources match."
      bulk={admin ? { action: bulkSources, filters, back, actions: [{ op: 'run', label: 'Run now' }, { op: 'enable', label: 'Turn on' }, { op: 'disable', label: 'Turn off', danger: true }] } : undefined} />
  );
}

// ------------------------------------------------------------------ users
export type UserRow = { id: string; name: string | null; email: string; image: string | null; role: string; state: string; stateCls: string; mfa: boolean; last: string | null };

export function UsersTable({ rows, ...c }: Common & { rows: UserRow[] }) {
  const columns: Column<UserRow>[] = [
    { id: 'name', accessorKey: 'email', header: 'User', size: 300, enableHiding: false,
      cell: ({ row: { original: u } }) => (
        <Link href={`/admin/users/${u.id}`} className="flex items-center gap-2.5">
          <Avatar user={u} size={32} />
          <span className="min-w-0"><span className="block truncate font-medium hover:text-primary">{u.name ?? u.email}</span><span className="muted block truncate text-xs">{u.email}</span></span>
        </Link>
      ) },
    { id: 'role', accessorKey: 'role', header: 'Role', size: 130 },
    { id: 'status', accessorKey: 'state', header: 'Status', size: 120, cell: ({ row }) => pill(row.original.state, row.original.stateCls) },
    { id: 'mfa', accessorKey: 'mfa', header: '2FA', size: 80, enableSorting: false, cell: ({ row }) => (row.original.mfa ? <span className="text-xs text-emerald-600">on</span> : <span className="muted text-xs">off</span>) },
    { id: 'last', accessorKey: 'last', header: 'Last sign-in', size: 130, cell: ({ row }) => <span className="text-xs">{row.original.last ?? <span className="muted">never</span>}</span> },
    { id: 'open', header: '', size: 44, enableSorting: false, enableHiding: false, enableResizing: false, cell: ({ row }) => <Link href={`/admin/users/${row.original.id}`} aria-label="Open"><ChevronRight className="h-4 w-4 text-muted-foreground" /></Link> },
  ];
  return <DataTable id="users" columns={columns} data={rows} getRowId={(r) => r.id} {...c} pin="name" empty="No users match." />;
}

// ------------------------------------------------------------------ knowledge base
export type KnowledgeRow = { id: string; title: string; citation: string | null; kind: string; kindCls: string; tier: number; passages: number; status: string; error: string | null };

export function KnowledgeTable({ rows, ...c }: Common & { rows: KnowledgeRow[] }) {
  const columns: Column<KnowledgeRow>[] = [
    { id: 'title', accessorKey: 'title', header: 'Document', size: 380, enableHiding: false, cell: ({ row: { original: d } }) => <div className="min-w-0"><Link className="font-medium hover:underline" href={`/knowledge/${d.id}`}>{d.title}</Link>{d.citation && <div className="muted truncate text-xs" title={d.citation}>{d.citation}</div>}</div> },
    { id: 'kind', accessorKey: 'kind', header: 'Kind', size: 110, cell: ({ row }) => pill(row.original.kind, row.original.kindCls) },
    { id: 'tier', accessorKey: 'tier', header: 'Tier', size: 70, cell: ({ row }) => <span className="text-xs">{row.original.tier}</span> },
    { id: 'passages', accessorKey: 'passages', header: 'Passages', size: 100, meta: { align: 'right' }, cell: ({ row }) => right(row.original.passages) },
    { id: 'status', accessorKey: 'status', header: 'Status', size: 100, cell: ({ row }) => (row.original.status === 'failed' ? <span className="text-xs text-red-600" title={row.original.error ?? ''}>failed</span> : <span className="text-xs">{row.original.status}</span>) },
  ];
  return <DataTable id="knowledge" columns={columns} data={rows} getRowId={(r) => r.id} {...c} pin="title" empty="No documents match." />;
}
