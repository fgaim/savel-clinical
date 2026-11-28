import { describe, expect, it } from 'vitest';
import { ROLES, ROLE_MATRIX, roleHas } from '@/lib/roles';

describe('roles', () => {
  it('are cumulative: analyst < editor < admin', () => {
    expect(roleHas('ADMIN', 'EDITOR')).toBe(true);
    expect(roleHas('EDITOR', 'ANALYST')).toBe(true);
    expect(roleHas('ANALYST', 'EDITOR')).toBe(false);
    expect(roleHas('EDITOR', 'ADMIN')).toBe(false);
  });
  it('matrix names only known roles', () => {
    const known = new Set(ROLES.map((r) => r.role));
    for (const g of ROLE_MATRIX) for (const r of g.rows) expect(known.has(r.min)).toBe(true);
  });
});
