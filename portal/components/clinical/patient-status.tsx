import { Badge } from '@/components/ui';
import type { PatientStatus } from '@/generated/prisma/client';

const META: Record<PatientStatus, { label: string; cls: string }> = {
  ACTIVE: { label: 'Monitored', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  INACTIVE: { label: 'Closed', cls: 'bg-muted text-muted-foreground' },
  ENTERED_IN_ERROR: { label: 'Entered in error', cls: 'bg-red-500/10 text-red-700 dark:text-red-300' },
};

export function PatientStatusBadge({ status }: { status: PatientStatus }) {
  return <Badge cls={META[status].cls}>{META[status].label}</Badge>;
}
