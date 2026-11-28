'use client';

import { useRef, useState } from 'react';

/**
 * Multi-select for a table (industry pattern): a checkbox per row, select all on the page, then
 * "select all N matching" across pages, and a bar of batch actions while anything is selected.
 *
 * Row checkboxes (`BulkCheck`) belong to the bar's form through the `form` attribute, so rows
 * keep their own forms (no nesting). With "all matching", the form sends `all=1` and the
 * current filters; the server action selects the rows itself.
 */
export function BulkTable({ id, action, total, filters, actions, back, children }: {
  id: string;
  /** The list as the user sees it (filters, sort, page): where the action returns. */
  back: string;
  action: (formData: FormData) => void | Promise<void>;
  total: number;
  filters: Record<string, string | undefined>;
  actions: { op: string; label: string; danger?: boolean; confirm?: string }[];
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  const [onPage, setOnPage] = useState(0);
  const [all, setAll] = useState(false);
  const rows = () => [...(box.current?.querySelectorAll<HTMLInputElement>(`input[data-bulk="${id}"]`) ?? [])];
  const recount = () => {
    const r = rows();
    setOnPage(r.length);
    setCount(r.filter((c) => c.checked).length);
    const head = box.current?.querySelector<HTMLInputElement>(`input[data-bulk-all="${id}"]`);
    if (head) { head.checked = r.length > 0 && r.every((c) => c.checked); head.indeterminate = r.some((c) => c.checked) && !head.checked; }
    if (!r.every((c) => c.checked)) setAll(false);
  };
  const clear = () => { rows().forEach((c) => { c.checked = false; }); setAll(false); recount(); };
  const selected = all ? total : count;
  return (
    <div
      ref={box}
      onChange={(e) => {
        const t = e.target as HTMLInputElement;
        if (t.dataset.bulkAll === id) rows().forEach((c) => { c.checked = t.checked; });
        if (t.dataset.bulkAll === id || t.dataset.bulk === id) recount();
      }}
    >
      {selected > 0 && (
        <form id={id} action={action} className="sticky top-14 z-20 mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-card px-3 py-2 text-sm shadow-sm md:top-2"
          onSubmit={(e) => {
            const btn = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
            const msg = btn?.dataset.confirm;
            if (msg && !window.confirm(msg.replace('{n}', String(selected)))) e.preventDefault();
          }}>
          <input type="hidden" name="back" value={back} />
          {all && <input type="hidden" name="all" value="1" />}
          {all && Object.entries(filters).map(([k, v]) => (v ? <input key={k} type="hidden" name={`f_${k}`} value={v} /> : null))}
          <span className="font-medium tabular-nums">{selected} selected</span>
          {!all && count === onPage && total > onPage && <button type="button" className="text-primary hover:underline" onClick={() => setAll(true)}>Select all {total} matching</button>}
          {all && <span className="muted text-xs">every row matching the current filters</span>}
          <span className="ml-auto flex flex-wrap gap-1">
            {actions.map((a) => <button key={a.op} name="op" value={a.op} data-confirm={a.confirm} className={`btn h-8 text-xs ${a.danger ? 'text-red-600 dark:text-red-400' : ''}`}>{a.label}</button>)}
            <button type="button" className="btn btn-ghost h-8 text-xs" onClick={clear}>Clear selection</button>
          </span>
        </form>
      )}
      {selected === 0 && <form id={id} action={action} className="hidden" />}
      {children}
    </div>
  );
}

/** The select-all checkbox for the header row. */
export function BulkAll({ id, label = 'Select all on this page' }: { id: string; label?: string }) {
  return <th className="w-8 p-3"><input type="checkbox" data-bulk-all={id} aria-label={label} className="h-4 w-4 accent-[var(--primary)]" /></th>;
}

/** A row's checkbox, sent as `ids` with the bulk form. */
export function BulkCheck({ id, value, label }: { id: string; value: string; label: string }) {
  return <td className="w-8 p-3"><input type="checkbox" form={id} name="ids" value={value} data-bulk={id} aria-label={label} className="h-4 w-4 accent-[var(--primary)]" /></td>;
}

/** A row's checkbox outside a table (a list row). */
export function BulkBox({ id, value, label }: { id: string; value: string; label: string }) {
  return <input type="checkbox" form={id} name="ids" value={value} data-bulk={id} aria-label={label} className="h-4 w-4 shrink-0 accent-[var(--primary)]" />;
}

/** The select-all checkbox outside a table. */
export function BulkAllBox({ id, label = 'Select all on this page' }: { id: string; label?: string }) {
  return <input type="checkbox" data-bulk-all={id} aria-label={label} className="h-4 w-4 accent-[var(--primary)]" />;
}
