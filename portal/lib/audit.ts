import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';

/** Append an audit entry. Never throws: auditing must not break the action it records. */
export async function audit(actorId: string | null, action: string, target?: string, payload?: Prisma.InputJsonValue) {
  try {
    await prisma.auditLog.create({ data: { actorId, action, target, payload } });
  } catch {
    /* logged by prisma */
  }
}
