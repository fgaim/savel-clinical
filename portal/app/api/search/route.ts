import { prisma } from '@/lib/prisma';
import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { retrieve } from '@/lib/retrieval';
import { RULE_SHORT } from '@/clinical/format';

/** ⌘K omni-search: patients by name or id, open flags by patient or title, and knowledge passages. */
export async function GET(req: Request) {
  const user = await requireApiAuth('NURSE');
  if (!user) return apiError(401, 'unauthorized');
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 100);
  if (q.length < 2) return Response.json({ hits: [] });
  const ci = { contains: q, mode: 'insensitive' as const };
  const [patients, flags, passages] = await Promise.all([
    prisma.patient.findMany({ where: { OR: [{ id: ci }, { givenName: ci }, { familyName: ci }] }, select: { id: true, givenName: true, familyName: true, region: true, birthDate: true }, take: 6, orderBy: { id: 'asc' } }),
    prisma.clinicalFlag.findMany({ where: { status: 'OPEN', severity: { not: 'INFO' }, OR: [{ title: ci }, { patient: { OR: [{ id: ci }, { givenName: ci }, { familyName: ci }] } }, { ruleId: q.toUpperCase() }] }, select: { id: true, title: true, ruleId: true, severity: true, patient: { select: { id: true, givenName: true, familyName: true } } }, take: 6, orderBy: [{ severity: 'desc' }, { openedAt: 'desc' }] }),
    q.length >= 4 ? retrieve(q, 4).catch(() => []) : Promise.resolve([]),
  ]);
  return Response.json({
    hits: [
      ...patients.map((p) => ({ kind: 'patient', id: p.id, title: `${p.givenName} ${p.familyName}`, subtitle: `${p.id} · ${p.region}`, href: `/patients/${p.id}` })),
      ...flags.map((f) => ({ kind: 'flag', id: f.id, title: f.title, subtitle: `${f.patient.givenName} ${f.patient.familyName} · ${f.ruleId} ${RULE_SHORT[f.ruleId] ?? ''}`, href: `/flags/${f.id}`, severity: f.severity })),
      ...passages.map((h) => ({ kind: 'kb', id: h.chunkId, title: h.title, subtitle: h.text.slice(0, 110), href: `/knowledge/${h.documentId}#p-${h.chunkId}` })),
    ],
  });
}
