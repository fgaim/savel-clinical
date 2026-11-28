import type { EntityStatus } from '@/generated/prisma/client';

/** How actor statuses read in the Portal ("dismissed" said nothing about what was decided). */
export const ENTITY_STATUS: Record<EntityStatus, { label: string; cls: string }> = {
  PROPOSED: { label: 'proposed', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  CONFIRMED: { label: 'confirmed', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  DISMISSED: { label: 'removed', cls: 'bg-zinc-500/15 muted' },
};
