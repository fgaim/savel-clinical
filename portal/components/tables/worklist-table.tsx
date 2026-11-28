'use client';

import Link from 'next/link';
import { DataTable, columnHelper, type Column, type TableView } from '@/components/data-table';
import { Badge, SeverityBadge, type Severity } from '@/components/ui';

export type WorklistRow = {
  id: string;
  severity: Severity;
  ruleId: string;
  ruleVersion: string;
  title: string;
  promptForReview: string;
  citationKey: string;
  status: string;
  patientId: string;
  syntheticId: string;
  patientName: string;
  region: string;
  meds: string[];
  evaluatedAt: string;
};

const h = columnHelper<WorklistRow>();

const columns: Column<WorklistRow>[] = [
  h.accessor('patientName', {
    id: 'patient',
    header: 'Patient',
    size: 190,
    enableHiding: false,
    cell: ({ row }) => (
      <div>
        <Link href={`/patients/${row.original.patientId}`} className="font-medium text-foreground hover:text-primary hover:underline">
          {row.original.patientName}
        </Link>
        <div className="font-mono text-xs text-muted-foreground">{row.original.syntheticId}</div>
      </div>
    ),
  }),
  h.accessor('severity', {
    id: 'severity',
    header: 'Severity',
    size: 120,
    cell: ({ row }) => (
      <div>
        <SeverityBadge severity={row.original.severity} compact />
        <div className="mt-1 font-mono text-[10px] text-muted-foreground">{row.original.ruleId} · v{row.original.ruleVersion}</div>
      </div>
    ),
  }),
  h.accessor('title', {
    id: 'rule',
    header: 'Review Prompt',
    size: 360,
    enableSorting: false,
    cell: ({ row }) => (
      <div>
        <Link href={`/flags/${row.original.id}`} className="font-medium hover:text-primary hover:underline">
          {row.original.title}
        </Link>
        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{row.original.promptForReview}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <Badge cls="bg-muted text-muted-foreground">{row.original.citationKey}</Badge>
          {row.original.status !== 'OPEN' && (
            <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">{row.original.status.toLowerCase()}</Badge>
          )}
        </div>
      </div>
    ),
  }),
  h.accessor('meds', {
    id: 'therapy',
    header: 'Active Therapy',
    size: 170,
    enableSorting: false,
    cell: ({ getValue }) => (
      <div className="flex flex-wrap gap-1">
        {(getValue() as string[]).map((m: string, idx: number) => (
          <Badge key={idx} cls="bg-secondary text-secondary-foreground capitalize">{m}</Badge>
        ))}
      </div>
    ),
  }),
  h.accessor('region', {
    id: 'region',
    header: 'Region',
    size: 140,
    cell: ({ getValue }) => <span className="text-xs text-muted-foreground">{getValue()}</span>,
  }),
  h.display({
    id: 'actions',
    header: 'Actions',
    size: 165,
    enableSorting: false,
    enableHiding: false,
    meta: { align: 'right' },
    cell: ({ row }) => (
      <div className="flex justify-end gap-1.5 whitespace-nowrap">
        <Link href={`/flags/${row.original.id}`} className="btn px-2.5 py-1 text-xs">Review</Link>
        <Link href={`/patients/${row.original.patientId}`} className="btn btn-ghost px-2 py-1 text-xs">Timeline</Link>
      </div>
    ),
  }),
];

export function WorklistTable({
  data, total, page, pageSize, sort, view, toolbar,
}: {
  data: WorklistRow[];
  total: number;
  page: number;
  pageSize: number;
  sort: { id: string; desc: boolean } | null;
  view: TableView;
  toolbar?: React.ReactNode;
}) {
  return (
    <DataTable
      id="worklist"
      columns={columns}
      data={data}
      getRowId={(r) => r.id}
      total={total}
      page={page}
      pageSize={pageSize}
      sort={sort}
      view={view}
      toolbar={toolbar}
      pin="patient"
      empty="No flags match the current filters."
    />
  );
}
