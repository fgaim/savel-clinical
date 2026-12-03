'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { DataTable, type Column, type TableView } from '@/components/data-table';
import { SeverityBadge, FlagStatusBadge, ActivityBadge, Badge } from '@/components/ui';
import { bulkFlags } from '@/clinical/actions';
import type { FlagSeverity, FlagStatus } from '@/generated/prisma/client';

export type WorklistRow = {
  id: string; patientId: string; patient: string; age: number; sex: string; region: string; clinician: string | null;
  severity: FlagSeverity; status: FlagStatus; reason?: string | null; ruleId: string; ruleVersion: string; title: string; prompt: string; citation: string;
  onset: string | null; opened: string; das: number | null; category: string | null; therapy: string[]; assignees: string[]; comments: number;
};

const ago = (iso: string | null) => {
  if (!iso) return '—';
  const d = Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? '1 day' : d < 60 ? `${d} days` : `${Math.round(d / 30)} months`;
};

export function WorklistTable({ rows, total, page, pageSize, sort, view, filters, back, toolbar }: { rows: WorklistRow[]; total: number; page: number; pageSize: number; sort: { id: string; desc: boolean } | null; view: TableView; filters: Record<string, string | undefined>; back: string; toolbar?: React.ReactNode }) {
  const columns: Column<WorklistRow>[] = [
    { id: 'patient', accessorKey: 'patient', header: 'Patient', size: 200, enableHiding: false, cell: ({ row: { original: r } }) => (
      <div className="min-w-0"><Link href={`/patients/${r.patientId}`} className="block truncate font-medium hover:text-primary">{r.patient}</Link><div className="truncate text-xs text-muted-foreground">{r.patientId} · {r.age} y · {r.sex[0]?.toUpperCase()}</div></div>
    ) },
    { id: 'severity', accessorKey: 'severity', header: 'Severity', size: 100, cell: ({ row: { original: r } }) => <div className="flex flex-col items-start gap-1"><SeverityBadge severity={r.severity} />{r.status !== 'OPEN' && <FlagStatusBadge status={r.status} />}</div> },
    { id: 'flag', accessorKey: 'title', header: 'Review prompt', size: 420, enableHiding: false, enableSorting: false, cell: ({ row: { original: r } }) => (
      <Link href={`/flags/${r.id}`} className="group block min-w-0">
        <div className="truncate font-medium group-hover:text-primary">{r.title}</div>
        <div className="line-clamp-2 text-xs text-muted-foreground">{r.status === 'DISMISSED' && r.reason ? <><span className="font-medium text-foreground/80">Dismissed: {r.reason}</span> · {r.prompt}</> : r.prompt}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground"><span className="chip">{r.ruleId} · v{r.ruleVersion}</span><span className="chip">{r.citation}</span>{r.comments > 0 && <span className="chip">{r.comments} comment{r.comments === 1 ? '' : 's'}</span>}{r.assignees.length > 0 && <span className="chip">→ {r.assignees.join(', ')}</span>}</div>
      </Link>
    ) },
    { id: 'onset', accessorKey: 'onset', header: 'Since', size: 95, cell: ({ row: { original: r } }) => <span className="text-xs whitespace-nowrap" title={r.onset ?? ''}>{ago(r.onset)}</span> },
    { id: 'activity', accessorKey: 'das', header: 'Activity', size: 150, enableSorting: false, cell: ({ row: { original: r } }) => <ActivityBadge category={r.category} value={r.das} /> },
    { id: 'therapy', accessorKey: 'therapy', header: 'Current therapy', size: 190, enableSorting: false, cell: ({ row: { original: r } }) => <div className="flex flex-wrap gap-1">{r.therapy.slice(0, 3).map((t) => <Badge key={t} cls="bg-muted text-foreground">{t}</Badge>)}</div> },
    { id: 'region', accessorKey: 'region', header: 'Region', size: 120, cell: ({ row }) => <span className="text-xs">{row.original.region}</span> },
    { id: 'clinician', accessorKey: 'clinician', header: 'Clinician', size: 140, enableSorting: false, cell: ({ row }) => <span className="text-xs">{row.original.clinician ?? '—'}</span> },
    { id: 'open', header: '', size: 44, enableSorting: false, enableHiding: false, enableResizing: false, cell: ({ row }) => <Link href={`/flags/${row.original.id}`} aria-label="Review" className="flex justify-end text-muted-foreground hover:text-primary"><ChevronRight className="h-4 w-4" /></Link> },
  ];
  return (
    <DataTable id="worklist" columns={columns} data={rows} getRowId={(r) => r.id} total={total} page={page} pageSize={pageSize} sort={sort} view={view} toolbar={toolbar} pin="patient"
      empty="No flags match. Nothing to review here."
      bulk={{ action: bulkFlags, filters, back, actions: [{ op: 'acknowledge', label: 'Acknowledge' }, { op: 'snooze', label: 'Snooze' }] }} />
  );
}
