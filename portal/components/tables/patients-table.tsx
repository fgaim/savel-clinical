'use client';

import Link from 'next/link';
import { DataTable, columnHelper, type Column, type TableView } from '@/components/data-table';
import { Badge, SeverityBadge, type Severity } from '@/components/ui';

export type PatientRow = {
  id: string;
  syntheticId: string;
  name: string;
  sex: string;
  region: string;
  rfPositive: boolean;
  acpaPositive: boolean;
  latestDas28: number | null;
  latestDasDate: string | null;
  meds: string[];
  topSeverity: Severity | null;
  reviewCount: number;
};

const h = columnHelper<PatientRow>();

const columns: Column<PatientRow>[] = [
  h.accessor('name', {
    id: 'patient',
    header: 'Patient',
    size: 200,
    enableHiding: false,
    cell: ({ row }) => (
      <div>
        <Link href={`/patients/${row.original.id}`} className="font-medium hover:text-primary hover:underline">
          {row.original.name}
        </Link>
        <div className="font-mono text-xs text-muted-foreground">{row.original.syntheticId} · {row.original.sex}</div>
      </div>
    ),
  }),
  h.accessor('region', {
    id: 'region',
    header: 'Region',
    size: 145,
    cell: ({ getValue }) => <span className="text-xs text-muted-foreground">{getValue()}</span>,
  }),
  h.display({
    id: 'serology',
    header: 'Serology',
    size: 130,
    enableSorting: false,
    cell: ({ row }) => (
      <div className="flex gap-1">
        {row.original.rfPositive && <Badge cls="bg-secondary text-secondary-foreground">RF+</Badge>}
        {row.original.acpaPositive && <Badge cls="bg-secondary text-secondary-foreground">ACPA+</Badge>}
        {!row.original.rfPositive && !row.original.acpaPositive && <span className="text-xs text-muted-foreground">Seronegative</span>}
      </div>
    ),
  }),
  h.accessor('latestDas28', {
    id: 'das28',
    header: 'Latest DAS28-CRP',
    size: 165,
    enableSorting: false,
    cell: ({ row }) =>
      row.original.latestDas28 !== null ? (
        <span className="font-mono text-xs">
          <strong>{row.original.latestDas28.toFixed(2)}</strong>
          {row.original.latestDasDate && <span className="ml-1.5 text-muted-foreground">({row.original.latestDasDate})</span>}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      ),
  }),
  h.accessor('meds', {
    id: 'therapy',
    header: 'Active Therapy',
    size: 190,
    enableSorting: false,
    cell: ({ getValue }) => (
      <div className="flex flex-wrap gap-1">
        {(getValue() as string[]).map((m: string, idx: number) => (
          <Badge key={idx} cls="bg-muted text-muted-foreground capitalize">{m}</Badge>
        ))}
      </div>
    ),
  }),
  h.display({
    id: 'flags',
    header: 'Open Flags',
    size: 150,
    enableSorting: false,
    cell: ({ row }) =>
      row.original.topSeverity ? (
        <div className="flex items-center gap-1.5">
          <SeverityBadge severity={row.original.topSeverity} compact />
          <span className="text-xs text-muted-foreground">{row.original.reviewCount} review</span>
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">None</span>
      ),
  }),
];

export function PatientsTable({
  data, total, page, pageSize, sort, view, toolbar,
}: {
  data: PatientRow[];
  total: number;
  page: number;
  pageSize: number;
  sort: { id: string; desc: boolean } | null;
  view: TableView;
  toolbar?: React.ReactNode;
}) {
  return (
    <DataTable
      id="patients"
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
      empty="No synthetic patients match the current filters."
    />
  );
}
