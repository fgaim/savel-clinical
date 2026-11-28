'use client';

import Link from 'next/link';
import { X } from 'lucide-react';
import { setNarrativeStatus, bulkNarratives } from '@/app/actions';
import { DataTable, type Column, type TableView } from '@/components/data-table';

export type NarrativeRow = {
  key: string; title: string; root: { id: string; title: string; line: string } | null; views: string | null;
  trend: string; trendCls: string; weekly: number[]; h48: number; week: number; srcNow: number; srcAll: number; need: number;
};

function Spark({ data }: { data: number[] }) {
  const max = Math.max(1, ...data);
  return (
    <div className="flex h-7 w-28 items-end gap-0.5" role="img" aria-label={`Posts per week: ${data.join(', ')}`}>
      {data.map((n, i) => <div key={i} className="flex-1 rounded-sm bg-[var(--color-brand)]" style={{ height: `${n ? Math.max(8, (n / max) * 100) : 4}%`, opacity: n ? (i === data.length - 1 ? 1 : 0.6) : 0.15 }} />)}
    </div>
  );
}

const num = (key: 'h48' | 'week' | 'need', header: string, hot?: (r: NarrativeRow) => boolean): Column<NarrativeRow> => ({
  id: key, accessorKey: key, header, size: 85, meta: { align: 'right' },
  cell: ({ row }) => <div className={`text-right tabular-nums ${hot?.(row.original) ? 'font-semibold text-red-600 dark:text-red-400' : ''}`}>{row.original[key] || (key === 'h48' ? '–' : 0)}</div>,
});

export function NarrativesTable({ rows, total, page, pageSize, sort, view, toolbar, editor, filters, back }: {
  rows: NarrativeRow[]; total: number; page: number; pageSize: number; sort: { id: string; desc: boolean } | null; view: TableView;
  toolbar: React.ReactNode; editor: boolean; filters: Record<string, string | undefined>; back: string;
}) {
  const columns: Column<NarrativeRow>[] = [
    { id: 'title', accessorKey: 'title', header: 'Narrative', size: 300, enableHiding: false,
      cell: ({ row: { original: r } }) => (
        <div className="min-w-0">
          <Link className="font-medium hover:underline" href={`/narratives/${r.key}`}>{r.title}</Link>
          {r.root && <div className="muted truncate text-xs" title={r.root.title}>{r.root.line}: <Link className="hover:underline" href={`/items/${r.root.id}`}>{r.root.title}</Link></div>}
          {r.views && <div className="muted text-xs">{r.views}</div>}
        </div>
      ) },
    { id: 'trend', accessorKey: 'trend', header: 'Trend', size: 100, cell: ({ row }) => <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${row.original.trendCls}`}>{row.original.trend}</span> },
    { id: 'weeks', header: '8 weeks', size: 135, enableSorting: false, cell: ({ row }) => <Spark data={row.original.weekly} /> },
    { ...num('h48', '48 h', (r) => r.h48 >= 3), size: 80 }, { ...num('week', 'This week'), size: 105 },
    { id: 'sources', accessorKey: 'srcAll', header: 'Sources', size: 105, meta: { align: 'right' }, cell: ({ row }) => <div className="text-right tabular-nums" title="This week / eight weeks">{row.original.srcNow}<span className="muted"> / {row.original.srcAll}</span></div> },
    { ...num('need', 'To respond'), size: 115 },
    ...(editor ? [{
      id: 'actions', header: '', size: 48, enableSorting: false, enableHiding: false, enableResizing: false,
      cell: ({ row }) => (
        <form action={setNarrativeStatus} className="flex justify-end">
          <input type="hidden" name="key" value={row.original.key} /><input type="hidden" name="status" value="NOT_NARRATIVE" /><input type="hidden" name="back" value={back} />
          <button className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" title="Remove: not a narrative. Off the radar and the briefs (posts are kept)" aria-label="Remove"><X className="h-4 w-4" /></button>
        </form>
      ),
    } as Column<NarrativeRow>] : []),
  ];
  return (
    <DataTable id="narratives" columns={columns} data={rows} getRowId={(r) => r.key} total={total} page={page} pageSize={pageSize} sort={sort} view={view} toolbar={toolbar} pin="title"
      empty="No narratives match."
      bulk={editor ? { action: bulkNarratives, filters, back, actions: [
        { op: 'merge', label: 'Merge selected', confirm: 'Merge {n} narratives into the one with the most posts? Later posts under their keys are filed there too.' },
        { op: 'remove', label: 'Remove', danger: true, confirm: 'Remove {n} narratives? They leave the radar and the briefs; their posts are kept. You can restore them under Removed.' },
      ] } : undefined} />
  );
}
