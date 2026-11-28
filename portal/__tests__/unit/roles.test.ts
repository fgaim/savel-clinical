import { describe, expect, it } from 'vitest';
import { ROLES, ROLE_MATRIX, roleHas, isStaff } from '@/lib/roles';

describe('roles', () => {
  it('staff roles are cumulative: nurse < clinician < clinical lead < admin', () => {
    expect(roleHas('ADMIN', 'CLINICAL_LEAD')).toBe(true);
    expect(roleHas('CLINICAL_LEAD', 'CLINICIAN')).toBe(true);
    expect(roleHas('CLINICIAN', 'NURSE')).toBe(true);
    expect(roleHas('NURSE', 'CLINICIAN')).toBe(false);
    expect(roleHas('CLINICIAN', 'CLINICAL_LEAD')).toBe(false);
  });
  it('patients have no staff capability, and staff are not patients', () => {
    expect(roleHas('PATIENT', 'NURSE')).toBe(false);
    expect(roleHas('ADMIN', 'PATIENT')).toBe(false);
    expect(roleHas('PATIENT', 'PATIENT')).toBe(true);
    expect(isStaff('PATIENT')).toBe(false);
  });
  it('matrix names only known roles', () => {
    const known = new Set(ROLES.map((r) => r.role));
    for (const g of ROLE_MATRIX) for (const r of g.rows) expect(known.has(r.min)).toBe(true);
  });
});
