'use server';

/**
 * Patient record actions: register, edit details, record and retract assessments, close and reopen
 * a record, mark it entered in error, purge one entered in error, and patient-portal access.
 * The domain rules are in clinical/patients.ts; who may do what is in lib/roles.ts (ROLE_MATRIX).
 * Every change is audited; rules re-run for the patient whenever their data or status changes.
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole, currentDatePrefs } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { invalidateShellCache } from '@/lib/shell';
import { createSetPasswordLink } from '@/lib/auth-tokens';
import { sendEmail } from '@/lib/email';
import { runRules } from '@/clinical/rules/run';
import {
  CLOSE_REASONS, ERROR_REASONS, ENTERED_IN_ERROR, FINAL, PORTAL_SOURCE, REASON_LABEL,
  assessmentObservations, nextPatientId, parseAssessmentForm, parsePatientForm, type PatientDetailsInput,
} from '@/clinical/patients';

import { REPRO, REPRO_STATUS, SCREENING, SCREEN_RESULTS, TERIFLUNOMIDE, VACCINES } from '@/clinical/safety';

const errorCode = (e: z.ZodError) => String(e.issues[0]?.path[0] ?? 'form');

/** A primary clinician must be an active rheumatologist or clinical lead. */
async function validClinician(id: string | null) {
  if (!id) return true;
  return !!(await prisma.user.findFirst({ where: { id, status: 'ACTIVE', role: { in: ['CLINICIAN', 'CLINICAL_LEAD'] } }, select: { id: true } }));
}

async function rerun(patientId: string, actorId: string) {
  const r = await runRules({ patientIds: [patientId], actorId });
  invalidateShellCache();
  revalidatePath(`/patients/${patientId}`);
  return r;
}

// ------------------------------------------------------------------ register and edit

export async function registerPatient(formData: FormData) {
  const user = await requireAuth('NURSE');
  const parsed = parsePatientForm(formData);
  if (!parsed.success) redirect(`/patients/new?error=${errorCode(parsed.error)}`);
  const d = parsed.data;
  if (!(await validClinician(d.primaryClinicianId))) redirect('/patients/new?error=primaryClinicianId');
  // The record number is the next in the series; a concurrent registration retries with the next one.
  let id = '';
  for (let attempt = 0; attempt < 3 && !id; attempt++) {
    try {
      id = await prisma.$transaction(async (tx) => {
        const next = await nextPatientId(tx);
        await tx.patient.create({ data: { id: next, syntheticId: next, ...d, origin: 'portal', registeredById: user.id, archetype: 'registered' } });
        return next;
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
  }
  if (!id) redirect('/patients/new?error=busy');
  await audit(user.id, 'patient.register', `patient:${id}`, { origin: 'portal' });
  invalidateShellCache();
  redirect(`/patients/${id}?saved=registered`);
}

const DETAIL_FIELDS = ['givenName', 'familyName', 'birthDate', 'sex', 'region', 'diagnosisDate', 'rfPositive', 'acpaPositive', 'smoker', 'comorbidities', 'primaryClinicianId'] as const satisfies readonly (keyof PatientDetailsInput)[];
const show = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : Array.isArray(v) ? v.join(', ') : v === null ? '' : String(v));

export async function updatePatient(formData: FormData) {
  const user = await requireAuth('NURSE');
  const id = String(formData.get('patientId'));
  const p = await prisma.patient.findUniqueOrThrow({ where: { id } });
  if (p.status === 'ENTERED_IN_ERROR') redirect(`/patients/${id}/edit?error=enteredInError`);
  const parsed = parsePatientForm(formData);
  if (!parsed.success) redirect(`/patients/${id}/edit?error=${errorCode(parsed.error)}`);
  const d = parsed.data;
  if (!(await validClinician(d.primaryClinicianId))) redirect(`/patients/${id}/edit?error=primaryClinicianId`);
  // Audit what changed, field by field (old -> new).
  const changes = Object.fromEntries(DETAIL_FIELDS.filter((k) => show(p[k]) !== show(d[k])).map((k) => [k, [show(p[k]), show(d[k])]]));
  if (!Object.keys(changes).length) redirect(`/patients/${id}?saved=unchanged`);
  if (changes.primaryClinicianId) {
    const names = await prisma.user.findMany({ where: { id: { in: changes.primaryClinicianId.filter(Boolean) } }, select: { id: true, name: true, email: true } });
    changes.primaryClinicianId = changes.primaryClinicianId.map((x) => names.find((u) => u.id === x)?.name ?? x);
  }
  await prisma.patient.update({ where: { id }, data: d });
  await audit(user.id, 'patient.update', `patient:${id}`, { changes });
  if (p.status === 'ACTIVE') await rerun(id, user.id);
  redirect(`/patients/${id}?saved=details`);
}

// ------------------------------------------------------------------ assessments

export async function recordAssessment(formData: FormData) {
  const user = await requireAuth('NURSE');
  const id = String(formData.get('patientId'));
  const p = await prisma.patient.findUniqueOrThrow({ where: { id }, select: { id: true, status: true, sex: true, region: true } });
  if (p.status !== 'ACTIVE') redirect(`/patients/${id}?error=closed`);
  const parsed = parseAssessmentForm(formData, (await currentDatePrefs()).timeZone);
  if (!parsed.success) redirect(`/patients/${id}/assess?error=${errorCode(parsed.error)}`);
  const a = parsed.data;
  const obs = assessmentObservations(a, p.sex);
  const enc = await prisma.$transaction(async (tx) => {
    const e = await tx.encounter.create({
      data: { patientId: id, occurredAt: a.occurredAt, encounterType: a.encounterType, clinicianName: user.name ?? user.email ?? 'Portal', location: `Rheumatology clinic, Region ${p.region}`, summary: a.summary ?? null, enteredById: user.id },
    });
    await tx.observation.createMany({ data: obs.map((o) => ({ ...o, patientId: id, encounterId: e.id, observedAt: a.occurredAt, source: PORTAL_SOURCE })) });
    return e;
  });
  await audit(user.id, 'patient.assessment', `patient:${id}`, { encounterId: enc.id, values: Object.fromEntries(obs.map((o) => [o.code, o.valueNum])) });
  const r = await rerun(id, user.id);
  const das = obs.find((o) => o.code === 'DAS28-CRP')?.valueNum;
  redirect(`/patients/${id}?assessed=${das ?? ''}&rules=${r.opened + r.reopened}-${r.resolved}#e-${enc.id}`);
}

export async function retractAssessment(formData: FormData) {
  const user = await requireAuth('NURSE');
  const encounterId = String(formData.get('encounterId'));
  const reason = String(formData.get('reason') ?? '').trim().slice(0, 300);
  const e = await prisma.encounter.findUniqueOrThrow({ where: { id: encounterId }, select: { id: true, patientId: true, enteredById: true, status: true } });
  // Only assessments entered here can be retracted here; source-system data is corrected at the source.
  if (!e.enteredById || e.status !== FINAL) redirect(`/patients/${e.patientId}?error=notRetractable`);
  if (e.enteredById !== user.id && !hasRole(user.role, 'CLINICIAN')) redirect(`/patients/${e.patientId}?error=notYours`);
  if (reason.length < 3) redirect(`/patients/${e.patientId}?error=reason#e-${e.id}`);
  await prisma.$transaction([
    prisma.encounter.update({ where: { id: e.id }, data: { status: ENTERED_IN_ERROR, retractedReason: reason, retractedById: user.id, retractedAt: new Date() } }),
    prisma.observation.updateMany({ where: { encounterId: e.id }, data: { status: ENTERED_IN_ERROR } }),
  ]);
  await audit(user.id, 'patient.assessment_retract', `patient:${e.patientId}`, { encounterId: e.id, reason });
  const r = await rerun(e.patientId, user.id);
  redirect(`/patients/${e.patientId}?saved=retracted&rules=${r.opened + r.reopened}-${r.resolved}#e-${e.id}`);
}

// ------------------------------------------------------------------ screening and prevention (R9–R12)

const SAFETY_CATEGORIES = ['screening', 'immunization', 'reproductive', 'drug_level'];

/**
 * Record screening results, vaccinations, reproductive status or a teriflunomide level. Each is its
 * own dated entry (not a visit); the rules re-run at once, so a documentation gap closes on save.
 */
export async function recordSafety(formData: FormData) {
  const user = await requireAuth('NURSE');
  const id = String(formData.get('patientId'));
  const p = await prisma.patient.findUniqueOrThrow({ where: { id }, select: { id: true, status: true, birthDate: true } });
  if (p.status !== 'ACTIVE') redirect(`/patients/${id}?error=closed`);
  const back = (code: string) => redirect(`/patients/${id}/safety?error=${code}`);
  const latest = new Date(); latest.setUTCHours(23, 59, 59, 999);
  /** A date-only field, stored at midday UTC so it reads as the same day in every time zone. */
  const day = (k: string) => {
    const v = String(formData.get(k) ?? '');
    const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : null;
    return d && !Number.isNaN(d.getTime()) && d <= latest && d >= p.birthDate ? d : null;
  };
  type Row = { category: string; code: string; valueText: string | null; valueNum: number | null; unit: string | null; observedAt: Date };
  const rows: Row[] = [];
  const screens = Object.keys(SCREENING).filter((c) => String(formData.get(`screen_${c}`) ?? '') in SCREEN_RESULTS);
  if (screens.length) {
    const d = day('screenedOn'); if (!d) back('safetyDate');
    for (const c of screens) rows.push({ category: 'screening', code: c, valueText: String(formData.get(`screen_${c}`)), valueNum: null, unit: null, observedAt: d! });
  }
  const vaccines = Object.keys(VACCINES).filter((c) => formData.get(`vacc_${c}`) === 'on');
  if (vaccines.length) {
    const d = day('vaccinatedOn'); if (!d) back('safetyDate');
    for (const c of vaccines) rows.push({ category: 'immunization', code: c, valueText: 'given', valueNum: null, unit: null, observedAt: d! });
  }
  const repro = String(formData.get('reproStatus') ?? '');
  if (repro in REPRO) {
    const d = day('reproOn'); if (!d) back('safetyDate');
    rows.push({ category: 'reproductive', code: REPRO_STATUS, valueText: repro, valueNum: null, unit: null, observedAt: d! });
  }
  const levelRaw = String(formData.get('teriflunomide') ?? '').trim().replace(',', '.');
  if (levelRaw) {
    const level = Number(levelRaw);
    if (!Number.isFinite(level) || level < 0 || level > 200) back('safetyLevel');
    const d = day('levelOn'); if (!d) back('safetyDate');
    rows.push({ category: 'drug_level', code: TERIFLUNOMIDE, valueText: null, valueNum: level, unit: 'mg/L', observedAt: d! });
  }
  if (!rows.length) back('safetyEmpty');
  await prisma.observation.createMany({ data: rows.map((r) => ({ ...r, patientId: id, source: PORTAL_SOURCE, provenance: 'structured_record' })) });
  await audit(user.id, 'patient.safety_record', `patient:${id}`, { entries: rows.map((r) => ({ code: r.code, value: r.valueText ?? r.valueNum, on: r.observedAt.toISOString().slice(0, 10) })) });
  const r = await rerun(id, user.id);
  redirect(`/patients/${id}?saved=safety&rules=${r.opened + r.reopened}-${r.resolved}#safety`);
}

/** Retract a screening or prevention entry made in the Portal: kept, marked entered in error, no longer read by the rules. */
export async function retractSafetyEntry(formData: FormData) {
  const user = await requireAuth('NURSE');
  const o = await prisma.observation.findUniqueOrThrow({ where: { id: String(formData.get('observationId')) }, select: { id: true, patientId: true, code: true, category: true, source: true, status: true, valueText: true, valueNum: true } });
  const reason = String(formData.get('reason') ?? '').trim().slice(0, 300);
  if (o.source !== PORTAL_SOURCE || o.status !== FINAL || !SAFETY_CATEGORIES.includes(o.category)) redirect(`/patients/${o.patientId}?error=notRetractable#safety`);
  if (reason.length < 3) redirect(`/patients/${o.patientId}?error=reason#safety`);
  await prisma.observation.update({ where: { id: o.id }, data: { status: ENTERED_IN_ERROR } });
  await audit(user.id, 'patient.safety_retract', `patient:${o.patientId}`, { observationId: o.id, code: o.code, value: o.valueText ?? o.valueNum, reason });
  const r = await rerun(o.patientId, user.id);
  redirect(`/patients/${o.patientId}?saved=safetyRetracted&rules=${r.opened + r.reopened}-${r.resolved}#safety`);
}

// ------------------------------------------------------------------ record status

const StatusInput = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ACTIVE'), reason: z.string().optional(), note: z.string().optional() }),
  z.object({ status: z.literal('INACTIVE'), reason: z.enum(Object.keys(CLOSE_REASONS) as [keyof typeof CLOSE_REASONS]), note: z.string().optional() }),
  z.object({ status: z.literal('ENTERED_IN_ERROR'), reason: z.enum(Object.keys(ERROR_REASONS) as [keyof typeof ERROR_REASONS]), note: z.string().optional() }),
]);

export async function setPatientStatus(formData: FormData) {
  const user = await requireAuth('CLINICIAN');
  const id = String(formData.get('patientId'));
  const parsed = StatusInput.safeParse({ status: formData.get('status'), reason: formData.get('reason') || undefined, note: String(formData.get('note') ?? '').trim().slice(0, 500) || undefined });
  if (!parsed.success) redirect(`/patients/${id}/edit?error=statusReason`);
  const s = parsed.data;
  if (s.status === 'INACTIVE' && s.reason === 'other' && !s.note) redirect(`/patients/${id}/edit?error=statusNote`);
  const p = await prisma.patient.findUniqueOrThrow({ where: { id }, select: { status: true } });
  if (p.status === s.status) redirect(`/patients/${id}/edit`);
  const now = new Date();
  const leaving = s.status !== 'ACTIVE';
  const label = s.status === 'ACTIVE' ? 'Reopened' : REASON_LABEL[s.reason] ?? s.reason;
  await prisma.$transaction([
    prisma.patient.update({ where: { id }, data: { status: s.status, statusReason: leaving ? s.reason : null, statusNote: s.note ?? null, statusAt: now, statusById: user.id } }),
    // A closed record is not monitored: its flags close, future visits are cancelled, portal access stops.
    ...(leaving
      ? [
          prisma.clinicalFlag.updateMany({ where: { patientId: id, status: { not: 'RESOLVED' } }, data: { status: 'RESOLVED', resolvedAt: now, reviewReason: `Record closed: ${label}` } }),
          prisma.appointment.updateMany({ where: { patientId: id, startsAt: { gte: now }, status: 'booked' }, data: { status: 'cancelled' } }),
          prisma.user.updateMany({ where: { patientId: id, role: 'PATIENT' }, data: { status: 'DISABLED' } }),
        ]
      : [prisma.user.updateMany({ where: { patientId: id, role: 'PATIENT' }, data: { status: 'ACTIVE' } })]),
  ]);
  await audit(user.id, s.status === 'ACTIVE' ? 'patient.reopen' : s.status === 'INACTIVE' ? 'patient.close' : 'patient.entered_in_error', `patient:${id}`, { from: p.status, reason: leaving ? s.reason : undefined, note: s.note });
  if (!leaving) await rerun(id, user.id);
  invalidateShellCache();
  redirect(`/patients/${id}?saved=${s.status === 'ACTIVE' ? 'reopened' : s.status === 'INACTIVE' ? 'closed' : 'enteredInError'}`);
}

/** Admin only, and only a record marked entered in error: everything about it is deleted. The audit log keeps that it existed. */
export async function purgePatient(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('patientId'));
  const p = await prisma.patient.findUniqueOrThrow({ where: { id }, select: { status: true, statusReason: true, origin: true, _count: { select: { encounters: true, observations: true, notes: true, flags: true } } } });
  if (p.status !== 'ENTERED_IN_ERROR') redirect(`/patients/${id}/edit?error=notEnteredInError`);
  if (String(formData.get('confirm') ?? '').trim().toUpperCase() !== id) redirect(`/patients/${id}/edit?error=confirm`);
  await prisma.$transaction([prisma.user.deleteMany({ where: { patientId: id, role: 'PATIENT' } }), prisma.patient.delete({ where: { id } })]);
  await audit(admin.id, 'patient.purge', `patient:${id}`, { reason: p.statusReason, origin: p.origin, counts: p._count });
  invalidateShellCache();
  redirect(`/patients?saved=purged`);
}

// ------------------------------------------------------------------ patient portal access

export async function invitePatientToPortal(formData: FormData) {
  const user = await requireAuth('NURSE');
  const id = String(formData.get('patientId'));
  const email = z.email().safeParse(String(formData.get('email') ?? '').trim().toLowerCase());
  if (!email.success) redirect(`/patients/${id}/edit?error=email`);
  const p = await prisma.patient.findUniqueOrThrow({ where: { id }, select: { status: true, givenName: true, account: { select: { id: true } } } });
  if (p.status !== 'ACTIVE') redirect(`/patients/${id}/edit?error=closed`);
  if (p.account) redirect(`/patients/${id}/edit?error=hasAccount`);
  if (await prisma.user.findUnique({ where: { email: email.data } })) redirect(`/patients/${id}/edit?error=emailTaken`);
  const account = await prisma.user.create({ data: { email: email.data, name: p.givenName, role: 'PATIENT', patientId: id, invitedById: user.id } });
  const link = await createSetPasswordLink(account.id, 'INVITE');
  const emailed = formData.get('sendEmail') ? (await sendEmail(email.data, 'Your Savel Clinical patient portal', `Hello ${p.givenName},\n\nYour clinic has invited you to the patient portal, where you can follow your own record and answer questionnaires.\n\nSet your password here (valid for 7 days): ${link}\n\nIf you did not expect this, ignore this email.`)).sent : false;
  await audit(user.id, 'user.create', `user:${account.id}`, { role: 'PATIENT', patientId: id, emailed });
  (await cookies()).set('clinical_flash', JSON.stringify({ email: email.data, link, emailed }), { httpOnly: true, sameSite: 'strict', maxAge: 300, path: `/patients/${id}/edit` });
  redirect(`/patients/${id}/edit?invited=1`);
}

export async function setPortalAccess(formData: FormData) {
  const user = await requireAuth('NURSE');
  const id = String(formData.get('patientId'));
  const on = formData.get('on') === '1';
  const p = await prisma.patient.findUniqueOrThrow({ where: { id }, select: { status: true, account: { select: { id: true } } } });
  if (!p.account) redirect(`/patients/${id}/edit`);
  if (on && p.status !== 'ACTIVE') redirect(`/patients/${id}/edit?error=closed`);
  await prisma.user.update({ where: { id: p.account.id }, data: { status: on ? 'ACTIVE' : 'DISABLED' } });
  await audit(user.id, 'user.status', `user:${p.account.id}`, { status: on ? 'ACTIVE' : 'DISABLED', patientId: id });
  redirect(`/patients/${id}/edit?saved=${on ? 'portalOn' : 'portalOff'}`);
}
