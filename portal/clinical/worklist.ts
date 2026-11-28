/** The worklist's filters as a Prisma where-clause: one definition for the page, bulk actions and counts. */
import type { Prisma } from '@/generated/prisma/client';

export type WorklistFilters = { q?: string; severity?: string; rule?: string; cls?: string; region?: string; status?: string; mine?: string; assigned?: string };

export function worklistWhere(f: WorklistFilters, userId: string): Prisma.ClinicalFlagWhereInput {
  const status = (['OPEN', 'ACKNOWLEDGED', 'SNOOZED', 'DISMISSED', 'RESOLVED'] as const).find((s) => s === f.status);
  const q = f.q?.trim();
  return {
    severity: f.severity === 'RED' || f.severity === 'AMBER' || f.severity === 'INFO' ? f.severity : { not: 'INFO' },
    ...(f.status === 'all' ? {} : { status: status ?? 'OPEN' }),
    ...(f.rule && /^R\d$/.test(f.rule) ? { ruleId: f.rule } : {}),
    ...(f.assigned ? { assignees: { some: { userId } } } : {}),
    patient: {
      ...(f.mine ? { primaryClinicianId: userId } : {}),
      ...(f.region ? { region: f.region } : {}),
      ...(f.cls ? { medications: { some: { endDate: null, status: { not: 'stopped' }, drugClass: f.cls } } } : {}),
      ...(q ? { OR: [{ id: { contains: q, mode: 'insensitive' } }, { givenName: { contains: q, mode: 'insensitive' } }, { familyName: { contains: q, mode: 'insensitive' } }] } : {}),
    },
  };
}
