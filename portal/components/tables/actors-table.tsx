'use client';

import Link from 'next/link';
import { setEntityStatus, bulkActors } from '@/app/actions';
import { DataTable, type Column, type TableView } from '@/components/data-table';

export type ActorRow = {
  id: string; name: string; affiliation: string | null; kind: string; accounts: string; posts: number; rebut: number; flag: number; amplify: number;
  status: string; statusLabel: string; statusCls: string; added: string; proposed: boolean;
  /** The stance shown (an editor's, else from its posts); null when there are not enough posts. */
  stance: { label: string; cls: string; title: string; manual: boolean } | null;
};

const num = (key: 'posts' | 'rebut' | 'flag' | 'amplify', header: string, sortable = false): Column<ActorRow> => ({
  id: key, accessorKey: key, header, size: 76, enableSorting: sortable, meta: { align: 'right' },
  cell: ({ row }) => <div className="text-right tabular-nums">{row.original[key]}</div>,
});

export function ActorsTable({ rows, total, page, pageSize, sort, view, toolbar, editor, removedView, filters, back }: {
  rows: ActorRow[]; total: number; page: number; pageSize: number; sort: { id: string; desc: boolean } | null; view: TableView;
  toolbar: React.ReactNode; editor: boolean; removedView: boolean; filters: Record<string, string | undefined>; back: string;
}) {
  const columns: Column<ActorRow>[] = [
    { id: 'name', accessorKey: 'name', header: 'Actor', size: 230, enableHiding: false,
      cell: ({ row }) => <div className="min-w-0"><Link className="font-medium hover:underline" href={`/entities/${row.original.id}`}>{row.original.name}</Link>{row.original.affiliation && <div className="muted truncate text-xs">{row.original.affiliation}</div>}</div> },
    { id: 'kind', accessorKey: 'kind', header: 'Kind', size: 95, cell: ({ row }) => <span className="text-xs">{row.original.kind}</span> },
    { id: 'accounts', accessorKey: 'accounts', header: 'Accounts', size: 170, enableSorting: false, cell: ({ row }) => <span className="muted block truncate text-xs" title={row.original.accounts}>{row.original.accounts || '-'}</span> },
    { id: 'stance', accessorKey: 'stance', header: 'Stance', size: 110, enableSorting: false,
      cell: ({ row: { original: { stance: s } } }) => s ? <span title={s.title} className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${s.cls}`}>{s.label}{s.manual ? ' ✎' : ''}</span> : <span className="muted text-xs" title="Not enough recent posts to tell">-</span> },
    num('posts', 'Posts', true), num('rebut', 'Rebut'), num('flag', 'Flag'), num('amplify', 'Amplify'),
    { id: 'status', accessorKey: 'status', header: 'Status', size: 110, cell: ({ row }) => <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${row.original.statusCls}`}>{row.original.statusLabel}</span> },
    { id: 'added', accessorKey: 'added', header: 'Added', size: 95, cell: ({ row }) => <span className="muted text-xs whitespace-nowrap">{row.original.added}</span> },
    ...(editor ? [{
      id: 'actions', header: '', size: 150, enableSorting: false, enableHiding: false, enableResizing: false,
      cell: ({ row }) => row.original.proposed ? (
        <form action={setEntityStatus} className="flex justify-end gap-1">
          <input type="hidden" name="id" value={row.original.id} />
          <button className="btn btn-primary h-7 px-2 text-xs" name="status" value="CONFIRMED">Confirm</button>
          <button className="btn h-7 px-2 text-xs" name="status" value="DISMISSED" title="Remove from Actors: its posts are unlinked, and this name or account is not proposed again">Remove</button>
        </form>
      ) : null,
    } as Column<ActorRow>] : []),
  ];
  return (
    <DataTable id="actors" columns={columns} data={rows} getRowId={(r) => r.id} total={total} page={page} pageSize={pageSize} sort={sort} view={view} toolbar={toolbar} pin="name"
      empty="No actors match."
      bulk={editor ? { action: bulkActors, filters, back, actions: removedView ? [{ op: 'restore', label: 'Restore' }] : [
        { op: 'confirm', label: 'Confirm' },
        { op: 'remove', label: 'Remove', danger: true, confirm: 'Remove {n} actors? Their posts are unlinked and these names are not proposed again. You can restore them under Removed.' },
      ] } : undefined} />
  );
}
