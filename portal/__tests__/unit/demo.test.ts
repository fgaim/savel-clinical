import { beforeEach, describe, expect, it, vi } from 'vitest';

const users: Record<string, { id: string; email: string; role: string; status: string }> = {
  real: { id: 'real', email: 'fitsum@savel.ai', role: 'CLINICIAN', status: 'ACTIVE' },
  nurse: { id: 'nurse', email: 'lena.berg@clinical.savel.ai', role: 'NURSE', status: 'ACTIVE' },
  admin: { id: 'admin', email: 'jonas.ek@clinical.savel.ai', role: 'ADMIN', status: 'ACTIVE' },
  pat: { id: 'pat', email: 'patient@clinical.savel.ai', role: 'PATIENT', status: 'ACTIVE' },
  outsider: { id: 'outsider', email: 'someone@savel.ai', role: 'NURSE', status: 'ACTIVE' },
  realPatient: { id: 'realPatient', email: 'p@example.com', role: 'PATIENT', status: 'ACTIVE' },
};
const audits: string[] = [];
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: async ({ where }: { where: { id: string } }) => users[where.id] ?? null } } }));
vi.mock('@/lib/audit', () => ({ audit: async (_: string, action: string) => void audits.push(action) }));

const { applyDemoRequest, canDemoAs, isDemoPersona } = await import('@/lib/demo');
const as = (id: string, role: string) => ({ id, role });

describe('demo personas', () => {
  beforeEach(() => { audits.length = 0; });

  it('recognises personas by domain only', () => {
    expect(isDemoPersona('lena.berg@clinical.savel.ai')).toBe(true);
    expect(isDemoPersona('someone@savel.ai')).toBe(false);
  });

  it('caps the target role at the real role; patients cannot demo', () => {
    expect(canDemoAs('CLINICIAN', 'NURSE')).toBe(true);
    expect(canDemoAs('CLINICIAN', 'PATIENT')).toBe(true);
    expect(canDemoAs('CLINICIAN', 'ADMIN')).toBe(false);
    expect(canDemoAs('ADMIN', 'ADMIN')).toBe(true);
    expect(canDemoAs('PATIENT', 'PATIENT')).toBe(false);
  });

  it('switches to an allowed persona and back', async () => {
    const t = await applyDemoRequest(as('real', 'CLINICIAN'), { demo: { op: 'switch', userId: 'nurse' } });
    expect(t).toMatchObject({ id: 'nurse', role: 'NURSE', realId: 'real', realRole: 'CLINICIAN' });
    expect(t.demoUntil).toBeGreaterThan(Date.now());
    const back = await applyDemoRequest(t, { demo: { op: 'return' } });
    expect(back).toMatchObject({ id: 'real', role: 'CLINICIAN' });
    expect(back.realId).toBeUndefined();
    expect(audits).toEqual(['demo.switch', 'demo.return']);
  });

  it('judges a switch by the real account, not the persona currently shown', async () => {
    const asNurse = await applyDemoRequest(as('real', 'CLINICIAN'), { demo: { op: 'switch', userId: 'nurse' } });
    const toPatient = await applyDemoRequest(asNurse, { demo: { op: 'switch', userId: 'pat' } });
    expect(toPatient).toMatchObject({ id: 'pat', realId: 'real' });
  });

  it('refuses escalation, non-personas, patients and malformed requests', async () => {
    const start = as('real', 'CLINICIAN');
    expect(await applyDemoRequest(start, { demo: { op: 'switch', userId: 'admin' } })).toEqual(start);
    expect(await applyDemoRequest(start, { demo: { op: 'switch', userId: 'outsider' } })).toEqual(start);
    expect(await applyDemoRequest(as('realPatient', 'PATIENT'), { demo: { op: 'switch', userId: 'pat' } })).toMatchObject({ id: 'realPatient' });
    expect(await applyDemoRequest(start, { user: { id: 'admin', role: 'ADMIN' } })).toEqual(start);
    expect(await applyDemoRequest(start, { demo: { op: 'switch' } })).toEqual(start);
    expect(audits.filter((a) => a === 'demo.switch_refused')).toHaveLength(3);
  });
});
