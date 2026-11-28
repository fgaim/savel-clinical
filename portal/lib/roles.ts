import type { Role } from '@/generated/prisma/client';

const RANK: Record<Role, number> = {
  CLINICIAN: 1,
  ADMIN: 2,
};

export function roleHas(role: Role, min: Role): boolean {
  return (RANK[role] ?? 0) >= (RANK[min] ?? 0);
}
