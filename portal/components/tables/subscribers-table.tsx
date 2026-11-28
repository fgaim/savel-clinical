'use client';

import { updateSubscriber, bulkSubscribers } from '@/app/actions';
import { DataTable, type Column, type TableView } from '@/components/data-table';

export type SubscriberRow = {
  id: string; name: string; email: string; affiliation: string | null; status: string; statusLabel: string; statusCls: string;
  weekly: boolean; daily: boolean; history: { text: string; warn?: boolean }[]; notSent: boolean;
};

type Props = {
  rows: SubscriberRow[]; total: number; page: number; pageSize: number; sort: { id: string; desc: boolean } | null; view: TableView;
  toolbar?: React.ReactNode; filters: Record<string, string | undefined>; back: string;
};

const person: Column<SubscriberRow> = {
  id: 'name', accessorKey: 'name', header: 'Person', size: 260, enableHiding: false,
  cell: ({ row: { original: s } }) => <div className="min-w-0"><div className="truncate font-medium">{s.name || s.email}</div>{s.name && <div className="muted truncate text-xs">{s.email}</div>}{s.affiliation && <div className="muted truncate text-xs">{s.affiliation}</div>}</div>,
};
const status: Column<SubscriberRow> = {
  id: 'status', accessorKey: 'status', header: 'Status', size: 130,
  cell: ({ row: { original: s } }) => <div><span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${s.statusCls}`}>{s.statusLabel}</span>{s.notSent && <div className="muted mt-1 text-xs">invitation not sent yet</div>}</div>,
};
const history: Column<SubscriberRow> = {
  id: 'added', accessorKey: 'id', header: 'History', size: 240,
  cell: ({ row }) => <div className="muted space-y-0.5 text-xs">{row.original.history.map((h, i) => <div key={i} className={h.warn ? 'text-red-700 dark:text-red-300' : ''}>{h.text}</div>)}</div>,
};

/** The editors' list (E150). */
export function SubscribersTable(p: Props) {
  const toggle = (k: 'weekly' | 'daily', header: string): Column<SubscriberRow> => ({
    id: k, accessorKey: k, header, size: 90, enableSorting: false,
    cell: ({ row: { original: s } }) => (
      <form action={updateSubscriber}><input type="hidden" name="back" value={p.back} /><input type="hidden" name="id" value={s.id} />
        <button name="op" value={k} disabled={s.status === 'DISABLED' || s.status === 'UNSUBSCRIBED'} className={`rounded-md px-2 py-0.5 text-xs disabled:opacity-50 ${s[k] ? 'bg-primary/10 text-primary' : 'muted hover:bg-muted'}`} title="Change">{s[k] ? 'yes' : 'no'}</button>
      </form>
    ),
  });
  const columns: Column<SubscriberRow>[] = [person, status, toggle('weekly', 'Weekly'), toggle('daily', 'Daily'), history, {
    id: 'actions', header: '', size: 170, enableSorting: false, enableHiding: false, enableResizing: false,
    cell: ({ row: { original: s } }) => (
      <form action={updateSubscriber} className="flex justify-end gap-1">
        <input type="hidden" name="back" value={p.back} /><input type="hidden" name="id" value={s.id} />
        {s.status === 'INVITED' && <button name="op" value="resend" className="btn btn-ghost h-7 px-2 text-xs">Resend</button>}
        {s.status !== 'DISABLED' && s.status !== 'UNSUBSCRIBED' && <button name="op" value="disable" className="btn btn-ghost h-7 px-2 text-xs" title="Stop the emails. The entry stays; an admin can delete it.">Disable</button>}
        {s.status === 'DISABLED' && <button name="op" value="enable" className="btn btn-ghost h-7 px-2 text-xs">Enable</button>}
      </form>
    ),
  }];
  return (
    <DataTable id="subscribers" columns={columns} data={p.rows} getRowId={(r) => r.id} total={p.total} page={p.page} pageSize={p.pageSize} sort={p.sort} view={p.view} toolbar={p.toolbar} pin="name"
      empty="Nobody here."
      bulk={{ action: bulkSubscribers, filters: p.filters, back: p.back, actions: [
        { op: 'resend', label: 'Resend invitations' },
        { op: 'disable', label: 'Disable', danger: true, confirm: 'Stop the emails to {n} subscribers? An admin can delete the entries later.' },
        { op: 'enable', label: 'Enable' },
      ] }} />
  );
}

/** Admins' review of disabled and unsubscribed entries, for deletion. */
export function SubscriberReviewTable(p: Props) {
  const columns: Column<SubscriberRow>[] = [person, status, history, {
    id: 'actions', header: '', size: 100, enableSorting: false, enableHiding: false, enableResizing: false,
    cell: ({ row }) => (
      <form action={updateSubscriber} className="flex justify-end">
        <input type="hidden" name="back" value={p.back} /><input type="hidden" name="id" value={row.original.id} />
        <button name="op" value="remove" className="btn h-7 px-2 text-xs text-red-600 dark:text-red-400" title="Delete the entry and its address for good">Delete</button>
      </form>
    ),
  }];
  return (
    <DataTable id="subscriber-review" columns={columns} data={p.rows} getRowId={(r) => r.id} total={p.total} page={p.page} pageSize={p.pageSize} sort={p.sort} view={p.view} toolbar={p.toolbar} pin="name"
      empty="Nothing to review."
      bulk={{ action: bulkSubscribers, filters: p.filters, back: p.back, actions: [{ op: 'delete', label: 'Delete', danger: true, confirm: 'Delete {n} entries and their addresses for good?' }] }} />
  );
}
