/**
 * Writing the synthetic cohort to the database (bulk), the synthetic care team, demo accounts,
 * and re-anchoring the cohort's dates to today. Synthetic data only.
 */
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import type { Prisma } from '@/generated/prisma/client';
import { CARE_TEAM, type PatientTimelineSnapshot } from '@/clinical/types';

const CHUNK = 5000;

async function inChunks<T>(rows: T[], write: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await write(rows.slice(i, i + CHUNK));
}

/**
 * Synthetic accounts (care team, demo patients) have no password: signed-in staff reach them from
 * the Demo personas page (lib/demo.ts). Set CLINICAL_DEMO_PASSWORD only for local automation
 * (e.g. Playwright) that must sign in as a persona directly.
 */
export const demoPasswordHash = async () => (process.env.CLINICAL_DEMO_PASSWORD ? bcrypt.hash(process.env.CLINICAL_DEMO_PASSWORD, 10) : null);

/** Synthetic care-team accounts (clinical/types.ts CARE_TEAM); returns key → user id. */
export async function ensureCareTeam(): Promise<Map<string, string>> {
  const hash = await demoPasswordHash();
  const out = new Map<string, string>();
  for (const m of CARE_TEAM) {
    const u = await prisma.user.upsert({
      where: { email: m.email },
      create: { email: m.email, name: m.name, title: m.title, role: m.role, passwordHash: hash, emailWeeklyBrief: m.role !== 'NURSE' },
      update: { name: m.name, title: m.title, role: m.role, passwordHash: hash },
      select: { id: true },
    });
    out.set(m.key, u.id);
  }
  return out;
}

/** Delete every patient and everything that hangs off them (cascades), and staff state tied to flags. */
export async function wipeCohort() {
  await prisma.user.updateMany({ where: { role: 'PATIENT' }, data: { patientId: null } });
  await prisma.user.deleteMany({ where: { role: 'PATIENT' } });
  await prisma.notification.deleteMany({ where: { type: { in: ['FLAG_RED', 'PRO_SUBMITTED', 'ASSIGNED', 'MENTION', 'COMMENT'] } } });
  // Never `TRUNCATE "Patient" CASCADE`: Postgres cascades a TRUNCATE to every table with a foreign
  // key to Patient whatever its rows, which includes User (patientId) and, through it, rule sets
  // and the audit log. Truncate the patient-scoped tables by name (Postgres refuses if anything
  // else references them), then delete the patients (User / ChatConversation links are SET NULL).
  await prisma.$executeRawUnsafe('TRUNCATE "Comment", "FlagAssignee", "ClinicalFlag", "ExtractedFact", "ClinicalNote", "Observation", "Encounter", "MedicationStatement", "Appointment", "QuestionnaireResponse", "PreVisitSummary", "RiskPrediction"');
  await prisma.patient.deleteMany({});
  await prisma.clinicBrief.deleteMany({});
}

export type CohortMeta = { seed: number; size: number; referenceDate: Date };

/** Persist a simulated cohort. Ids are the simulator's (SYN-RA-0001…), so links are stable across reseeds. */
export async function writeCohort(cohort: PatientTimelineSnapshot[], meta: CohortMeta, team: Map<string, string>) {
  const patients: Prisma.PatientCreateManyInput[] = cohort.map((p) => ({
    id: p.id, syntheticId: p.syntheticId, givenName: p.givenName, familyName: p.familyName, birthDate: new Date(p.birthDate), sex: p.sex, region: p.region,
    diagnosisDate: new Date(p.diagnosisDate), rfPositive: p.rfPositive, acpaPositive: p.acpaPositive, comorbidities: p.comorbidities, smoker: p.smoker ?? false,
    primaryClinicianId: p.primaryClinicianKey ? (team.get(p.primaryClinicianKey) ?? null) : null, archetype: String(p.archetype), syntheticSeed: meta.seed,
    groundTruth: (p.groundTruth ?? {}) as unknown as Prisma.InputJsonValue,
  }));
  await inChunks(patients, (c) => prisma.patient.createMany({ data: c }));
  await inChunks(cohort.flatMap((p) => p.encounters.map((e) => ({ id: e.id, patientId: p.id, occurredAt: new Date(e.occurredAt), encounterType: e.encounterType, clinicianName: e.clinicianName, location: e.location, summary: e.summary ?? null }))), (c) => prisma.encounter.createMany({ data: c }));
  await inChunks(cohort.flatMap((p) => p.observations.map((o) => ({
    id: o.id, patientId: p.id, encounterId: o.encounterId ?? null, observedAt: new Date(o.observedAt), category: o.category, code: o.code, valueNum: o.valueNum, valueText: o.valueText ?? null,
    unit: o.unit ?? null, refLow: o.refLow ?? null, refHigh: o.refHigh ?? null, source: o.source, provenance: o.provenance,
  }))), (c) => prisma.observation.createMany({ data: c }));
  await inChunks(cohort.flatMap((p) => p.medications.map((m) => ({
    id: m.id, patientId: p.id, drugName: m.drugName, drugClass: m.drugClass, dose: m.dose, doseUnit: m.doseUnit, frequency: m.frequency, route: m.route, startDate: new Date(m.startDate),
    endDate: m.endDate ? new Date(m.endDate) : null, status: m.status, isFullDose: m.isFullDose, taperingReviewAt: m.taperingReviewAt ? new Date(m.taperingReviewAt) : null, changeReason: m.changeReason ?? null, source: m.source,
  }))), (c) => prisma.medicationStatement.createMany({ data: c }));
  await inChunks(cohort.flatMap((p) => p.notes.map((n) => ({ id: n.id, patientId: p.id, encounterId: n.encounterId ?? null, authoredAt: new Date(n.authoredAt), authorRole: n.authorRole, authorName: n.authorName ?? null, language: n.language, rawText: n.rawText }))), (c) => prisma.clinicalNote.createMany({ data: c }));
  await inChunks(cohort.flatMap((p) => (p.appointments ?? []).map((a) => ({ id: a.id, patientId: p.id, clinicianId: a.clinicianKey ? (team.get(a.clinicianKey) ?? null) : null, startsAt: new Date(a.startsAt), minutes: a.minutes, kind: a.kind, reason: a.reason }))), (c) => prisma.appointment.createMany({ data: c }));
  await prisma.setting.upsert({
    where: { key: 'cohort.meta' },
    create: { key: 'cohort.meta', value: { seed: meta.seed, size: meta.size, referenceDate: meta.referenceDate.toISOString(), generatedAt: new Date().toISOString(), simulator: 'ra-cohort.v2' } },
    update: { value: { seed: meta.seed, size: meta.size, referenceDate: meta.referenceDate.toISOString(), generatedAt: new Date().toISOString(), simulator: 'ra-cohort.v2' } },
  });
}

/**
 * Demo patient accounts for the patient portal: a few synthetic patients with rich histories,
 * each signing in with the demo password. Chosen deterministically from the cohort.
 */
export async function ensureDemoPatients(cohort: PatientTimelineSnapshot[], count = 3): Promise<{ email: string; patientId: string; name: string }[]> {
  const hash = await demoPasswordHash();
  const advanced = (p: PatientTimelineSnapshot) => p.medications.some((m) => !m.endDate && (m.drugClass === 'bDMARD' || m.drugClass === 'tsDMARD'));
  const picks = cohort.filter((p) => p.archetype === 'typical' && p.encounters.length >= 14 && advanced(p)).slice(0, count);
  const out: { email: string; patientId: string; name: string }[] = [];
  for (const [i, p] of picks.entries()) {
    const email = i === 0 ? 'patient@clinical.savel.ai' : `patient${i + 1}@clinical.savel.ai`;
    const name = `${p.givenName} ${p.familyName}`;
    await prisma.user.upsert({
      where: { email },
      create: { email, name, role: 'PATIENT', patientId: p.id, passwordHash: hash },
      update: { name, role: 'PATIENT', patientId: p.id, passwordHash: hash },
    });
    // A demo patient always has a visit coming up (with their primary rheumatologist).
    if (!(await prisma.appointment.count({ where: { patientId: p.id, startsAt: { gte: new Date() } } }))) {
      const when = new Date(Date.now() + (9 + i * 3) * 86_400_000);
      while (when.getUTCDay() === 0 || when.getUTCDay() === 6) when.setTime(when.getTime() + 86_400_000);
      when.setUTCHours(8 + i, 30, 0, 0);
      const pat = await prisma.patient.findUnique({ where: { id: p.id }, select: { primaryClinicianId: true } });
      await prisma.appointment.create({ data: { id: `${p.id}-APT-DEMO`, patientId: p.id, clinicianId: pat?.primaryClinicianId ?? null, startsAt: when, minutes: 30, kind: 'rheumatologist', reason: 'Routine follow-up' } });
    }
    out.push({ email, patientId: p.id, name });
  }
  return out;
}

/**
 * Shift every clinical date by `days` (positive: later), so a cohort generated weeks ago reads as
 * current: today's appointments are today, and time-based rules see the same intervals.
 */
export async function reanchorCohort(days: number, actorId: string | null) {
  if (!days) return 0;
  const iv = `${days} days`;
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`UPDATE "Patient" SET "birthDate" = "birthDate" + $1::interval, "diagnosisDate" = "diagnosisDate" + $1::interval`, iv),
    prisma.$executeRawUnsafe(`UPDATE "Encounter" SET "occurredAt" = "occurredAt" + $1::interval`, iv),
    prisma.$executeRawUnsafe(`UPDATE "Observation" SET "observedAt" = "observedAt" + $1::interval`, iv),
    prisma.$executeRawUnsafe(`UPDATE "MedicationStatement" SET "startDate" = "startDate" + $1::interval, "endDate" = "endDate" + $1::interval, "taperingReviewAt" = "taperingReviewAt" + $1::interval`, iv),
    prisma.$executeRawUnsafe(`UPDATE "ClinicalNote" SET "authoredAt" = "authoredAt" + $1::interval`, iv),
    prisma.$executeRawUnsafe(`UPDATE "Appointment" SET "startsAt" = "startsAt" + $1::interval`, iv),
    prisma.$executeRawUnsafe(`UPDATE "QuestionnaireResponse" SET "submittedAt" = "submittedAt" + $1::interval, "reviewedAt" = "reviewedAt" + $1::interval`, iv),
    prisma.$executeRawUnsafe(`UPDATE "ClinicalFlag" SET "onsetAt" = "onsetAt" + $1::interval, "evaluatedAt" = "evaluatedAt" + $1::interval, "reviewedAt" = "reviewedAt" + $1::interval, "snoozedUntil" = "snoozedUntil" + $1::interval`, iv),
  ]);
  // Ground-truth dates live in JSON: shift them too so evaluation stays aligned.
  const rows = await prisma.patient.findMany({ select: { id: true, groundTruth: true } });
  const shift = (s: string | null) => (s ? new Date(new Date(s).getTime() + days * 86_400_000).toISOString() : s);
  for (const r of rows) {
    const g = r.groundTruth as { labels?: { onsetDate: string; endDate: string | null }[]; latent?: { date: string }[]; tapers?: { date: string }[] };
    g.labels?.forEach((l) => { l.onsetDate = shift(l.onsetDate)!; l.endDate = shift(l.endDate); });
    g.latent?.forEach((l) => { l.date = shift(l.date)!.slice(0, 10); });
    g.tapers?.forEach((t) => { t.date = shift(t.date)!; });
    await prisma.patient.update({ where: { id: r.id }, data: { groundTruth: g as Prisma.InputJsonValue } });
  }
  const meta = await prisma.setting.findUnique({ where: { key: 'cohort.meta' } });
  if (meta) {
    const v = meta.value as { referenceDate: string };
    await prisma.setting.update({ where: { key: 'cohort.meta' }, data: { value: { ...(meta.value as object), referenceDate: shift(v.referenceDate) } } });
  }
  await staffDemoClinic(new Map((await prisma.user.findMany({ where: { email: 'astrid.lindholm@clinical.savel.ai' }, select: { id: true } })).map((u) => ['clin-lindholm', u.id])));
  await audit(actorId, 'cohort.reanchor', 'patients:all', { days });
  return rows.length;
}

/** Days between the cohort's reference date and today (positive: the cohort is behind). */
export async function cohortLagDays(): Promise<number> {
  const meta = await prisma.setting.findUnique({ where: { key: 'cohort.meta' } });
  if (!meta) return 0;
  const ref = new Date((meta.value as { referenceDate: string }).referenceDate);
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  return Math.round((today.getTime() - ref.getTime()) / 86_400_000);
}

/**
 * Synthetic patient-portal activity: a few patients answered questionnaires or wrote in their diary
 * in the last three weeks (more often when their disease is active), so Today and the timeline show
 * patient-reported data waiting for review. Deterministic per patient id.
 */
export async function seedPatientReported(cohort: PatientTimelineSnapshot[], demoPatientIds: string[] = []) {
  const { scoreQuestionnaire } = await import('@/clinical/portal/questionnaires');
  const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 0;
  const now = Date.now();
  const rows: Prisma.QuestionnaireResponseCreateManyInput[] = [];
  const obs: Prisma.ObservationCreateManyInput[] = [];
  for (const p of cohort) {
    const h = hash(p.id);
    const das = p.observations.filter((o) => o.code === 'DAS28-CRP').at(-1)?.valueNum ?? 3;
    const demo = demoPatientIds.includes(p.id);
    if (!demo && h % 100 >= (das > 3.2 ? 14 : 5)) continue;
    const a = Math.max(0, Math.min(1, (das - 1.8) / 4));
    const kinds = demo ? ['vas', 'flare_diary'] as const : [(['vas', 'rapid3', 'flare_diary'] as const)[h % 3]!];
    kinds.forEach((kind, i) => {
      const when = new Date(now - ((h >> (4 + i)) % 20 + 1 + i * 6) * 86_400_000 - (h % 600) * 60_000);
      const v = (k: number) => String(Math.max(0, Math.min(100, Math.round(a * 70 + ((h >> k) % 25)))));
      const answers: Record<string, string> = kind === 'vas' ? { pain: v(3), fatigue: v(5), global: v(7) }
        : kind === 'flare_diary' ? { flare: das > 3.6 || h % 7 === 0 ? '1' : '0', stiffness: String(Math.round(a * 90 + (h % 20))), swollen: String(Math.round(a * 6)), pain: v(9) }
        : Object.fromEntries([...['f_dress', 'f_bed', 'f_cup', 'f_walk', 'f_wash', 'f_bend', 'f_tap', 'f_car', 'f_walk3', 'f_sport'].map((k, j) => [k, String(Math.min(3, Math.floor(a * 3 + ((h >> j) % 3) / 3)))]), ['pain', v(11)], ['global', v(13)]]);
      const s = scoreQuestionnaire(kind, answers);
      const id = `${p.id}-QR-${i + 1}`;
      rows.push({ id, patientId: p.id, kind, answers, scores: s.scores as Prisma.InputJsonValue, submittedAt: when, note: kind === 'flare_diary' && answers.flare === '1' ? 'Worse in the mornings this week, hands mostly.' : null });
      for (const o of s.observations) obs.push({ patientId: p.id, observedAt: when, category: 'pro', code: o.code, valueNum: o.value, unit: o.unit, source: 'patient_portal', provenance: 'patient_reported', questionnaireId: id });
    });
  }
  if (rows.length) await prisma.questionnaireResponse.createMany({ data: rows });
  if (obs.length) await prisma.observation.createMany({ data: obs });
  return rows.length;
}

/**
 * The demo rheumatologist runs this week's outpatient clinic: she takes about half of the
 * rheumatologist slots in the next three days (any primary clinician), so her Today looks like a
 * real clinic day. Deterministic (hash of the appointment id).
 */
export async function staffDemoClinic(team: Map<string, string>) {
  const astrid = team.get('clin-lindholm');
  if (!astrid) return 0;
  return prisma.$executeRawUnsafe(
    `UPDATE "Appointment" SET "clinicianId" = $1 WHERE kind = 'rheumatologist' AND "startsAt" >= now() AND "startsAt" < now() + interval '3 days' AND ('x' || substr(md5(id), 1, 2))::bit(8)::int % 2 = 0`,
    astrid,
  );
}
