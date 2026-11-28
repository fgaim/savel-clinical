'use client';

/**
 * erena's data table (E154), on TanStack Table v9: one component for every list, so tables get
 * the features users expect without each page re-implementing them.
 *
 * - Sorting, paging and rows per page are server-side and live in the URL (`sort`, `dir`,
 *   `page`, `size`): the page queries all rows, not only the visible ones.
 * - Each column has a menu (sort ascending or descending, hide); "Columns" shows or hides any;
 *   columns can be resized. Visibility and widths are remembered per table (a cookie, so the
 *   server renders them without a flash).
 * - Row selection: a checkbox per row, Shift-click for ranges, select the page, then "select
 *   all N matching"; selection survives paging. A bar of batch actions posts the ids (or the
 *   filters, for all matching) to a server action.
 * - The header sticks while scrolling and the selection and first column stay pinned.
 */
import { useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useTable, tableFeatures, rowSortingFeature, rowPaginationFeature, rowSelectionFeature, columnVisibilityFeature,
  columnSizingFeature, columnResizingFeature, columnPinningFeature, createColumnHelper,
  type ColumnDef, type SortingState, type RowSelectionState, type ColumnVisibilityState as VisibilityState, type ColumnSizingState, type Header,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Columns3, EyeOff, MoreVertical } from 'lucide-react';

export const tableFeatureSet = tableFeatures({
  rowSortingFeature, rowPaginationFeature, rowSelectionFeature, columnVisibilityFeature,
  columnSizingFeature, columnResizingFeature, columnPinningFeature,
});
export type Features = typeof tableFeatureSet;
export type Column<T extends Record<string, unknown>> = ColumnDef<Features, T, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const columnHelper = <T extends Record<string, unknown>>() => createColumnHelper<Features, T>();

export type BulkAction = { op: string; label: string; danger?: boolean; confirm?: string };
export type TableView = { hidden: string[]; sizes: Record<string, number> };

const SIZES = [10, 25, 50, 100];
const SELECT_ID = '_select';

export function DataTable<T extends Record<string, unknown>>({
  id, columns, data, getRowId, total, page, pageSize, sort, view, toolbar, empty, bulk, pin,
}: {
  /** Stable id: the batch form's id and the key its view (columns, widths) is remembered under. */
  id: string;
  columns: Column<T>[];
  data: T[];
  getRowId: (row: T) => string;
  /** Rows matching the current filters (all pages). */
  total: number;
  page: number;
  pageSize: number;
  /** The server's current sort (id and direction), from the URL. */
  sort: { id: string; desc: boolean } | null;
  /** Remembered view (from the cookie, read by the page on the server). */
  view: TableView;
  /** Search and filters, rendered by the page, shown left of the Columns menu. */
  toolbar?: React.ReactNode;
  empty?: React.ReactNode;
  /** Batch actions; without it the table has no selection. */
  bulk?: { action: (formData: FormData) => void | Promise<void>; actions: BulkAction[]; filters: Record<string, string | undefined>; back: string };
  /** Column pinned at the start with the selection column (usually the name). */
  pin?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const go = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) (v === undefined ? next.delete(k) : next.set(k, v));
    router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false });
  };

  // One menu open at a time (a column's, or 'columns'); a click outside or Escape closes it.
  const [menu, setMenu] = useState<string | null>(null);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [allMatching, setAllMatching] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(() => Object.fromEntries(view.hidden.map((c) => [c, false])));
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>(view.sizes);
  const lastClickedIdx = useRef<number | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveView = (vis: VisibilityState, sizes: ColumnSizingState, debounce = false) => {
    const write = () => {
      const v: TableView = { hidden: Object.entries(vis).filter(([, on]) => !on).map(([c]) => c), sizes };
      document.cookie = `clinical_table_${id}=${encodeURIComponent(JSON.stringify(v))}; path=/; max-age=31536000; SameSite=Lax`;
    };
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (debounce) saveTimer.current = setTimeout(write, 200);
    else write();
  };

  const all = useMemo<Column<T>[]>(() => (bulk ? [{
    id: SELECT_ID, size: 40, minSize: 40, enableSorting: false, enableHiding: false, enableResizing: false,
    header: ({ table }) => (
      <input type="checkbox" aria-label="Select all on this page" className="h-4 w-4 accent-[var(--primary)]"
        checked={table.getIsAllPageRowsSelected()}
        ref={(el) => { if (el) el.indeterminate = table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected(); }}
        onChange={(e) => { table.toggleAllPageRowsSelected(e.target.checked); if (!e.target.checked) setAllMatching(false); }} />
    ),
    cell: ({ row, table }) => (
      <input
        type="checkbox"
        aria-label="Select row"
        className="h-4 w-4 accent-[var(--primary)]"
        checked={row.getIsSelected()}
        onChange={() => {}}
        onClick={(e) => {
          e.stopPropagation();
          const rows = table.getRowModel().rows;
          const idx = rows.findIndex((r) => r.id === row.id);
          const nextChecked = !row.getIsSelected();
          if (e.shiftKey && lastClickedIdx.current !== null && idx !== -1) {
            const [lo, hi] = [Math.min(lastClickedIdx.current, idx), Math.max(lastClickedIdx.current, idx)];
            setRowSelection((prev) => {
              const next = { ...prev };
              for (let i = lo; i <= hi; i++) {
                const rid = rows[i]?.id;
                if (!rid) continue;
                if (nextChecked) next[rid] = true;
                else delete next[rid];
              }
              return next;
            });
            setAllMatching(false);
          } else {
            row.toggleSelected(nextChecked);
          }
          if (idx !== -1) lastClickedIdx.current = idx;
        }}
      />
    ),
  } as Column<T>, ...columns] : columns), [bulk, columns]);

  const sorting: SortingState = sort ? [sort] : [];
  const table = useTable({
    features: tableFeatureSet,
    columns: all,
    data,
    getRowId,
    rowCount: total,
    manualSorting: true,
    manualPagination: true,
    enableRowSelection: !!bulk,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    defaultColumn: { size: 140, minSize: 60, maxSize: 900 },
    state: {
      sorting, rowSelection, columnVisibility, columnSizing,
      pagination: { pageIndex: page - 1, pageSize },
      columnPinning: { start: [...(bulk ? [SELECT_ID] : []), ...(pin ? [pin] : [])], end: [] },
    },
    onSortingChange: (u) => {
      const next = typeof u === 'function' ? u(sorting) : u;
      const s = next[0];
      go({ sort: s?.id, dir: s ? (s.desc ? 'desc' : 'asc') : undefined, page: undefined });
    },
    onPaginationChange: (u) => {
      const next = typeof u === 'function' ? u({ pageIndex: page - 1, pageSize }) : u;
      go({ page: next.pageIndex ? String(next.pageIndex + 1) : undefined, size: next.pageSize !== 25 ? String(next.pageSize) : undefined });
    },
    onRowSelectionChange: (u) => { setRowSelection((prev) => (typeof u === 'function' ? u(prev) : u)); setAllMatching(false); },
    onColumnVisibilityChange: (u) => setColumnVisibility((prev) => { const v = typeof u === 'function' ? u(prev) : u; saveView(v, columnSizing); return v; }),
    onColumnSizingChange: (u) => setColumnSizing((prev) => { const v = typeof u === 'function' ? u(prev) : u; saveView(columnVisibility, v, true); return v; }),
  }, (s) => s);

  const selectedIds = Object.keys(rowSelection).filter((k) => rowSelection[k]);
  const selected = allMatching ? total : selectedIds.length;
  const pageAllSelected = data.length > 0 && table.getIsAllPageRowsSelected();
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(page * pageSize, total);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const formRef = useRef<HTMLFormElement>(null);
  const hideable = table.getAllLeafColumns().filter((c) => c.getCanHide());

  return (
    <div onKeyDown={(e) => { if (e.key === 'Escape' && menu) { e.stopPropagation(); setMenu(null); } }}>
      {menu && <div className="fixed inset-0 z-[35]" aria-hidden onClick={() => setMenu(null)} />}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{toolbar}</div>
        {hideable.length > 0 && (
          <div className={`relative ${menu === 'columns' ? 'z-40' : ''}`}>
            <button type="button" className="btn h-9 text-sm" aria-haspopup="menu" aria-expanded={menu === 'columns'} onClick={() => setMenu(menu === 'columns' ? null : 'columns')}><Columns3 className="h-4 w-4" />Columns</button>
            {menu === 'columns' && (
              <div role="menu" tabIndex={-1} ref={(el) => el?.focus({ preventScroll: true })} className="absolute right-0 mt-1 w-52 rounded-lg border border-border bg-popover p-2 text-sm shadow-lg outline-none">
                {hideable.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-muted">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />
                    {typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id}
                  </label>
                ))}
                <button type="button" className="mt-1 w-full rounded px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted" onClick={() => { setColumnVisibility({}); setColumnSizing({}); saveView({}, {}); setMenu(null); }}>Reset columns</button>
              </div>
            )}
          </div>
        )}
      </div>

      {bulk && selected > 0 && (
        <form ref={formRef} action={async (fd) => { await bulk.action(fd); setRowSelection({}); setAllMatching(false); }} className="sticky top-14 z-20 mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-card px-3 py-2 text-sm shadow-sm md:top-2"
          onSubmit={(e) => {
            const msg = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.dataset.confirm;
            if (msg && !window.confirm(msg.replace('{n}', String(selected)))) e.preventDefault();
          }}>
          <input type="hidden" name="back" value={bulk.back} />
          {allMatching ? <>
            <input type="hidden" name="all" value="1" />
            {Object.entries(bulk.filters).map(([k, v]) => (v ? <input key={k} type="hidden" name={`f_${k}`} value={v} /> : null))}
          </> : selectedIds.map((v) => <input key={v} type="hidden" name="ids" value={v} />)}
          <span className="font-medium tabular-nums">{selected} selected</span>
          {!allMatching && pageAllSelected && total > selectedIds.length && <button type="button" className="text-primary hover:underline" onClick={() => setAllMatching(true)}>Select all {total} matching</button>}
          {allMatching && <span className="muted text-xs">every row matching the current filters</span>}
          <span className="ml-auto flex flex-wrap gap-1">
            {bulk.actions.map((a) => <button key={a.op} name="op" value={a.op} data-confirm={a.confirm} className={`btn h-8 text-xs ${a.danger ? 'text-red-600 dark:text-red-400' : ''}`}>{a.label}</button>)}
            <button type="button" className="btn btn-ghost h-8 text-xs" onClick={() => { setRowSelection({}); setAllMatching(false); }}>Clear selection</button>
          </span>
        </form>
      )}

      <div className={`panel max-h-[calc(100vh-12rem)] overflow-auto ${menu && menu !== 'columns' ? 'min-h-48' : ''}`}>
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm" style={{ minWidth: table.getTotalSize() }}>
          <thead className="label text-left">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => <HeaderCell key={h.id} header={h} table={table} lastPinned={h.column.id === (pin ?? (bulk ? SELECT_ID : undefined))} open={menu === h.column.id} setOpen={(o) => setMenu(o ? h.column.id : null)} />)}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className={`group ${row.getIsSelected() ? 'bg-primary/5' : 'hover:bg-muted/40'}`}>
                {row.getVisibleCells().map((cell) => {
                  const pinned = cell.column.getIsPinned();
                  const lastPinned = pinned && cell.column.id === (pin ?? (bulk ? SELECT_ID : undefined));
                  return (
                    <td key={cell.id} className={`overflow-hidden border-b border-border p-3 align-top ${pinned ? `sticky z-[1] ${lastPinned ? 'border-r border-border/60' : ''} ${row.getIsSelected() ? 'bg-[color-mix(in_srgb,var(--primary)_5%,var(--card))]' : 'bg-card group-hover:bg-[color-mix(in_srgb,var(--muted)_40%,var(--card))]'}` : ''}`}
                      style={{ width: cell.column.getSize(), maxWidth: cell.column.getSize(), ...(pinned ? { insetInlineStart: cell.column.getStart('start') } : {}) }}>
                      <table.FlexRender cell={cell} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!data.length && <div className="p-8 text-center text-sm text-muted-foreground">{empty ?? 'Nothing here.'}</div>}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <span className="tabular-nums">{total ? `${from}–${to} of ${total}` : '0 rows'}</span>
        <label className="flex items-center gap-2">Rows per page
          <select className="input h-8 w-auto py-0" value={pageSize} onChange={(e) => table.setPageSize(Number(e.target.value))}>
            {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <div className="ml-auto flex items-center gap-1">
          <PagerButton label="First page" disabled={page <= 1} onClick={() => table.firstPage()}><ChevronsLeft className="h-4 w-4" /></PagerButton>
          <PagerButton label="Previous page" disabled={page <= 1} onClick={() => table.previousPage()}><ChevronLeft className="h-4 w-4" /></PagerButton>
          <span className="px-2 tabular-nums">Page {page} of {pages}</span>
          <PagerButton label="Next page" disabled={page >= pages} onClick={() => table.nextPage()}><ChevronRight className="h-4 w-4" /></PagerButton>
          <PagerButton label="Last page" disabled={page >= pages} onClick={() => table.lastPage()}><ChevronsRight className="h-4 w-4" /></PagerButton>
        </div>
      </div>
    </div>
  );
}

function PagerButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="rounded-md p-1.5 hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent">{children}</button>;
}

/** A header: click to sort, a menu to sort either way or hide, and a handle to resize. */
function HeaderCell<T extends Record<string, unknown>>({ header, table, lastPinned, open, setOpen }: { header: Header<Features, T, unknown>; table: { FlexRender: (p: { header: Header<Features, T, unknown> }) => React.ReactNode }; lastPinned: boolean; open: boolean; setOpen: (open: boolean) => void }) {
  const c = header.column;
  const pinned = c.getIsPinned();
  const sorted = c.getIsSorted();
  const Icon = sorted === 'asc' ? ArrowUp : sorted === 'desc' ? ArrowDown : ArrowUpDown;
  const align = (c.columnDef.meta as { align?: 'right' } | undefined)?.align === 'right';
  const hasMenu = c.getCanSort() || c.getCanHide();
  return (
    <th className={`group/h relative border-b border-border bg-[var(--panel-2,var(--card))] p-3 font-medium whitespace-nowrap sticky top-0 ${lastPinned ? 'border-r border-border/60' : ''} ${open ? 'z-40' : pinned ? 'z-20' : 'z-10'}`}
      style={{ width: header.getSize(), ...(pinned ? { insetInlineStart: c.getStart('start') } : {}) }}
      aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}>
      <div className={`flex min-w-0 items-center gap-1 ${align ? 'justify-end' : ''} ${hasMenu ? 'pr-4' : ''}`}>
        {c.getCanSort() ? (
          <button type="button" onClick={c.getToggleSortingHandler()} className={`inline-flex min-w-0 items-center gap-1 font-[inherit] tracking-[inherit] uppercase hover:text-foreground ${sorted ? 'text-foreground' : ''}`}>
            <span className="truncate"><table.FlexRender header={header} /></span><Icon className={`h-3 w-3 shrink-0 ${sorted ? '' : 'opacity-40'}`} />
          </button>
        ) : <span className="truncate"><table.FlexRender header={header} /></span>}
        {(c.getCanSort() || c.getCanHide()) && (
          <div className="absolute top-1/2 right-1.5 -translate-y-1/2">
            <button type="button" aria-label="Column options" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
              className={`rounded bg-[var(--panel-2,var(--card))] p-0.5 hover:bg-muted focus:opacity-100 ${open ? 'opacity-100' : 'opacity-0 group-hover/h:opacity-100'}`}><MoreVertical className="h-3.5 w-3.5" /></button>
            {open && (
              <div role="menu" tabIndex={-1} ref={(el) => el?.focus({ preventScroll: true })} className="absolute right-0 mt-1 w-40 rounded-lg border border-border bg-popover p-1 text-xs font-normal tracking-normal normal-case shadow-lg outline-none">
                {c.getCanSort() && <>
                  <MenuItem onClick={() => { c.toggleSorting(false); setOpen(false); }}><ArrowUp className="h-3.5 w-3.5" />Sort ascending</MenuItem>
                  <MenuItem onClick={() => { c.toggleSorting(true); setOpen(false); }}><ArrowDown className="h-3.5 w-3.5" />Sort descending</MenuItem>
                </>}
                {c.getCanHide() && <MenuItem onClick={() => { c.toggleVisibility(false); setOpen(false); }}><EyeOff className="h-3.5 w-3.5" />Hide column</MenuItem>}
              </div>
            )}
          </div>
        )}
      </div>
      {c.getCanResize() && (
        <div onMouseDown={header.getResizeHandler()} onTouchStart={header.getResizeHandler()} onDoubleClick={() => c.resetSize()}
          className={`absolute top-0 right-0 h-full w-1.5 cursor-col-resize touch-none select-none ${c.getIsResizing() ? 'bg-primary' : 'hover:bg-primary/40'}`} title="Drag to resize; double-click to reset" />
      )}
    </th>
  );
}

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" role="menuitem" onClick={onClick} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted">{children}</button>;
}
