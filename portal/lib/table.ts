/** Server side of the data table (E154): URL paging and sorting, and the remembered view. */
import { cookies } from 'next/headers';
import type { TableView } from '@/components/data-table';

const SIZES = [10, 25, 50, 100];

/** Page, rows per page and sort from the URL; `sortable` lists the columns the server can sort by. */
export function tableParams(sp: { page?: string; size?: string; sort?: string; dir?: string }, sortable: string[], fallback: { id: string; desc: boolean } | null = null) {
  const size = SIZES.includes(Number(sp.size)) ? Number(sp.size) : 25;
  const page = Math.max(1, Math.floor(Number(sp.page) || 1));
  const sort = sp.sort && sortable.includes(sp.sort) ? { id: sp.sort, desc: sp.dir !== 'asc' } : fallback;
  return { page, size, skip: (page - 1) * size, sort, dir: (sort?.desc ? 'desc' : 'asc') as 'asc' | 'desc', explicit: !!sp.sort };
}

/** A table's remembered columns and widths (set by the table in a cookie); `hidden` applies until someone changes the columns. */
export async function tableView(id: string, hidden: string[] = []): Promise<TableView> {
  try {
    const raw = (await cookies()).get(`clinical_table_${id}`)?.value;
    if (!raw) return { hidden, sizes: {} };
    const v = JSON.parse(decodeURIComponent(raw));
    return { hidden: Array.isArray(v?.hidden) ? v.hidden.filter((x: unknown) => typeof x === 'string') : [], sizes: v?.sizes && typeof v.sizes === 'object' ? v.sizes : {} };
  } catch {
    return { hidden, sizes: {} };
  }
}
