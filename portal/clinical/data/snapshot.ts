/**
 * Loading patient timelines from the database as PatientTimelineSnapshot (clinical/types.ts),
 * the one shape the rules engine, summaries, extraction and evaluation read.
 */
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import type { PatientTimelineSnapshot } from '@/clinical/types';

// Final rows only: a retracted (entered-in-error) assessment stays in the record but is never read
// by rules, briefs, the assistant or the evaluation (clinical/patients.ts).
const INCLUDE = {
  encounters: { where: { status: 'final' }, orderBy: { occurredAt: 'asc' } },
  observations: { where: { status: 'final' }, orderBy: { observedAt: 'asc' } },
  medications: { orderBy: { startDate: 'asc' } },
  notes: { orderBy: { authoredAt: 'asc' } },
} satisfies Prisma.PatientInclude;

/**
 * Scoring against the ground truth reads the simulation as generated: generated patients only,
 * without anything entered in the Portal since (the ground truth knows nothing about it).
 */
const SCORED_INCLUDE = {
  ...INCLUDE,
  encounters: { where: { status: 'final', enteredById: null }, orderBy: { occurredAt: 'asc' } },
  observations: { where: { status: 'final', source: { not: 'portal_entry' } }, orderBy: { observedAt: 'asc' } },
} satisfies Prisma.PatientInclude;

type Row = Prisma.PatientGetPayload<{ include: typeof INCLUDE }>;

export function toSnapshot(p: Row, withGroundTruth = false): PatientTimelineSnapshot {
  return {
    id: p.id,
    syntheticId: p.syntheticId,
    givenName: p.givenName,
    familyName: p.familyName,
    birthDate: p.birthDate.toISOString().slice(0, 10),
    sex: p.sex === 'male' ? 'male' : 'female',
    region: p.region,
    diagnosisDate: p.diagnosisDate.toISOString().slice(0, 10),
    rfPositive: p.rfPositive,
    acpaPositive: p.acpaPositive,
    smoker: p.smoker,
    comorbidities: p.comorbidities,
    archetype: withGroundTruth ? p.archetype : 'hidden',
    encounters: p.encounters.map((e) => ({ id: e.id, occurredAt: e.occurredAt.toISOString(), encounterType: e.encounterType, clinicianName: e.clinicianName, location: e.location, summary: e.summary ?? undefined })),
    observations: p.observations.map((o) => ({
      id: o.id, encounterId: o.encounterId, observedAt: o.observedAt.toISOString(), category: o.category as 'disease_activity' | 'pro' | 'safety_lab', code: o.code,
      valueNum: o.valueNum, valueText: o.valueText, unit: o.unit, refLow: o.refLow, refHigh: o.refHigh, source: o.source, provenance: o.provenance,
    })),
    medications: p.medications.map((m) => ({
      id: m.id, drugName: m.drugName, drugClass: m.drugClass as PatientTimelineSnapshot['medications'][number]['drugClass'], dose: m.dose, doseUnit: m.doseUnit, frequency: m.frequency,
      route: m.route, startDate: m.startDate.toISOString(), endDate: m.endDate?.toISOString() ?? null, status: m.status as 'active' | 'tapered' | 'stopped', isFullDose: m.isFullDose,
      taperingReviewAt: m.taperingReviewAt?.toISOString() ?? null, changeReason: m.changeReason, source: m.source,
    })),
    notes: p.notes.map((n) => ({ id: n.id, encounterId: n.encounterId, authoredAt: n.authoredAt.toISOString(), authorRole: n.authorRole, authorName: n.authorName, language: n.language === 'sv' ? 'sv' : 'en', rawText: n.rawText })),
    // Ground truth is for the evaluation harness only: the rules engine never receives it.
    groundTruth: withGroundTruth ? (p.groundTruth as unknown as PatientTimelineSnapshot['groundTruth']) : undefined,
  };
}

/** One patient by database id or synthetic id (SYN-RA-0001). */
export async function loadPatientSnapshot(idOrSyntheticId: string, opts: { groundTruth?: boolean } = {}): Promise<PatientTimelineSnapshot | null> {
  const p = await prisma.patient.findFirst({ where: { OR: [{ id: idOrSyntheticId }, { syntheticId: idOrSyntheticId }] }, include: INCLUDE });
  return p ? toSnapshot(p, opts.groundTruth) : null;
}

/**
 * Many patients, in pages, for batch work. `active`: records under monitoring only (the rules run);
 * `groundTruth`: generated patients as generated, with their labels (evaluation and backtests).
 */
export async function* snapshotBatches(opts: { ids?: string[]; groundTruth?: boolean; active?: boolean; batch?: number } = {}): AsyncGenerator<PatientTimelineSnapshot[]> {
  const batch = opts.batch ?? 100;
  let cursor: string | undefined;
  const where: Prisma.PatientWhereInput = { ...(opts.ids ? { id: { in: opts.ids } } : {}), ...(opts.active ? { status: 'ACTIVE' } : {}), ...(opts.groundTruth ? { origin: 'generator' } : {}) };
  for (;;) {
    const rows = await prisma.patient.findMany({
      where,
      include: opts.groundTruth ? SCORED_INCLUDE : INCLUDE,
      orderBy: { id: 'asc' },
      take: batch,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (!rows.length) return;
    yield rows.map((r) => toSnapshot(r, opts.groundTruth));
    cursor = rows.at(-1)!.id;
    if (rows.length < batch) return;
  }
}
