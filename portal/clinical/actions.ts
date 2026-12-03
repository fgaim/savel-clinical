'use server';

/**
 * Clinical server actions: flag review (spec §4.4, §4.8: human in the loop, every action logged),
 * collaboration on flags, the rule-version workflow (draft → backtest → review → approval by a
 * clinical lead who is not the author → active), patient actions, and the patient portal.
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { notify, flagFollowers } from '@/lib/notify';
import { mentionedIds, plainMentions } from '@/lib/mentions';
import { invalidateShellCache } from '@/lib/shell';
import { settingNumber, getSetting } from '@/lib/settings';
import { enqueuePrime, enqueueBacktest, enqueueCohort, enqueueExplanation, enqueueExtraction, enqueueRules, enqueueSummary } from '@/lib/queue';
import { parseRulesetYaml, defaultRulesetYaml } from '@/clinical/config-loader';
import { clearActiveRulesetCache } from '@/clinical/rules/active';
import { runRules } from '@/clinical/rules/run';
import { scoreQuestionnaire, QUESTIONNAIRES, type QuestionnaireKind } from '@/clinical/portal/questionnaires';
import { cohortLagDays, reanchorCohort } from '@/clinical/data/cohort';
import { worklistWhere } from '@/clinical/worklist';
import { parseDismissal, type DismissReasonCode } from '@/clinical/dismissal';

const back = (formData: FormData, fallback: string) => {
  const b = String(formData.get('back') ?? '');
  return b.startsWith('/') && !b.startsWith('//') ? b : fallback;
};

// ------------------------------------------------------------------ flag review
export async function reviewFlag(formData: FormData) {
  const user = await requireAuth('NURSE');
  const id = String(formData.get('id'));
  const action = z.enum(['acknowledge', 'dismiss', 'snooze', 'reopen']).parse(formData.get('action'));
  let reason = String(formData.get('reason') ?? '').trim().slice(0, 500) || null;
  let reasonCode: DismissReasonCode | null = null;
  if (action === 'dismiss') {
    if (!hasRole(user.role, 'CLINICIAN')) redirect(`/flags/${id}?error=role`);
    const d = parseDismissal(formData.get('reasonCode'), formData.get('reason'));
    if (!d.ok) redirect(`/flags/${id}?error=${d.error}`);
    reasonCode = d.code;
    reason = d.note;
  }
  const days = Number(formData.get('days') ?? 0) || (await settingNumber('clinical.snoozeDays')) || 30;
  const status = action === 'acknowledge' ? 'ACKNOWLEDGED' : action === 'dismiss' ? 'DISMISSED' : action === 'snooze' ? 'SNOOZED' : 'OPEN';
  const f = await prisma.clinicalFlag.update({
    where: { id },
    data: { status, reviewedById: action === 'reopen' ? null : user.id, reviewedAt: action === 'reopen' ? null : new Date(), reviewReason: action === 'reopen' ? null : reason, reviewReasonCode: reasonCode, snoozedUntil: action === 'snooze' ? new Date(Date.now() + days * 86_400_000) : null },
    select: { id: true, ruleId: true, ruleVersion: true, patientId: true },
  });
  await audit(user.id, `flag.${action}`, `flag:${id}`, { ruleId: f.ruleId, ruleVersion: f.ruleVersion, patientId: f.patientId, reason, ...(reasonCode ? { reasonCode } : {}), ...(action === 'snooze' ? { days } : {}) });
  invalidateShellCache();
  revalidatePath(`/flags/${id}`);
  revalidatePath('/worklist');
  revalidatePath('/eval');
  revalidatePath(`/patients/${f.patientId}`);
  redirect(back(formData, `/flags/${id}?saved=${action}`));
}

/** Acknowledge, snooze or assign several flags at once (worklist bulk bar). */
export async function bulkFlags(formData: FormData) {
  const user = await requireAuth('NURSE');
  const op = z.enum(['acknowledge', 'snooze']).parse(formData.get('op'));
  // "Select all matching" sends the filters (f_*) instead of ids.
  const filters = Object.fromEntries([...formData.entries()].filter(([k]) => k.startsWith('f_')).map(([k, v]) => [k.slice(2), String(v)]));
  const ids = formData.get('all')
    ? (await prisma.clinicalFlag.findMany({ where: worklistWhere(filters, user.id), select: { id: true }, take: 500 })).map((f) => f.id)
    : formData.getAll('ids').map(String).filter(Boolean).slice(0, 500);
  const rules = new Map((await prisma.clinicalFlag.findMany({ where: { id: { in: ids } }, select: { id: true, ruleId: true, ruleVersion: true, patientId: true } })).map((f) => [f.id, f]));
  const days = (await settingNumber('clinical.snoozeDays')) || 30;
  await prisma.clinicalFlag.updateMany({ where: { id: { in: ids }, status: { in: ['OPEN', 'SNOOZED'] } }, data: op === 'acknowledge' ? { status: 'ACKNOWLEDGED', reviewedById: user.id, reviewedAt: new Date() } : { status: 'SNOOZED', reviewedById: user.id, reviewedAt: new Date(), snoozedUntil: new Date(Date.now() + days * 86_400_000) } });
  for (const id of ids) {
    const f = rules.get(id);
    await audit(user.id, `flag.${op}`, `flag:${id}`, { bulk: true, ...(f ? { ruleId: f.ruleId, ruleVersion: f.ruleVersion, patientId: f.patientId } : {}) });
  }
  invalidateShellCache();
  revalidatePath('/worklist');
  redirect(back(formData, `/worklist?saved=${op}&n=${ids.length}`));
}

export async function requestExplanation(formData: FormData) {
  const user = await requireAuth('NURSE');
  const id = String(formData.get('id'));
  await enqueueExplanation({ flagId: id });
  await audit(user.id, 'flag.explain_request', `flag:${id}`);
  redirect(`/flags/${id}?explaining=1`);
}

// ------------------------------------------------------------------ collaboration on flags
const CommentInput = z.object({ flagId: z.string().min(1).max(40), parentId: z.string().max(40).optional(), body: z.string().trim().min(1).max(5000) });

export async function addComment(formData: FormData) {
  const user = await requireAuth('NURSE');
  const input = CommentInput.parse({ flagId: formData.get('flagId'), parentId: formData.get('parentId') || undefined, body: formData.get('body') });
  const flag = await prisma.clinicalFlag.findUniqueOrThrow({ where: { id: input.flagId }, select: { id: true, title: true, patientId: true } });
  const parent = input.parentId ? await prisma.comment.findFirst({ where: { id: input.parentId, flagId: flag.id }, select: { id: true, parentId: true } }) : null;
  const followers = await flagFollowers(flag.id);
  const c = await prisma.comment.create({ data: { flagId: flag.id, authorId: user.id, parentId: parent ? (parent.parentId ?? parent.id) : null, body: input.body } });
  await audit(user.id, 'comment.create', `comment:${c.id}`, { flagId: flag.id, parentId: c.parentId });
  const href = `/flags/${flag.id}#c-${c.id}`;
  const about = `${flag.title} (${flag.patientId})`;
  const who = user.name ?? user.email;
  const mentioned = mentionedIds(input.body);
  const excerpt = plainMentions(input.body);
  await notify(mentioned, { type: 'MENTION', title: `${who} mentioned you on “${about}”`, body: excerpt, href, actorId: user.id });
  await notify(followers.filter((f) => !mentioned.includes(f)), { type: 'COMMENT', title: `${who} commented on “${about}”`, body: excerpt, href, actorId: user.id });
  revalidatePath(`/flags/${flag.id}`);
}

export async function deleteComment(formData: FormData) {
  const user = await requireAuth('NURSE');
  const id = String(formData.get('id'));
  const c = await prisma.comment.findUniqueOrThrow({ where: { id }, select: { authorId: true, flagId: true } });
  if (c.authorId !== user.id && user.role !== 'ADMIN') redirect(`/flags/${c.flagId}?error=notYours`);
  await prisma.comment.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit(user.id, 'comment.delete', `comment:${id}`, { flagId: c.flagId });
  revalidatePath(`/flags/${c.flagId}`);
}

export async function assignFlag(formData: FormData) {
  const user = await requireAuth('NURSE');
  const flagId = String(formData.get('flagId'));
  const userId = String(formData.get('userId'));
  const [flag, assignee] = await Promise.all([
    prisma.clinicalFlag.findUniqueOrThrow({ where: { id: flagId }, select: { title: true, patientId: true } }),
    prisma.user.findFirst({ where: { id: userId, status: 'ACTIVE', role: { not: 'PATIENT' } }, select: { id: true } }),
  ]);
  if (!assignee) redirect(`/flags/${flagId}?error=assignee`);
  await prisma.flagAssignee.upsert({ where: { flagId_userId: { flagId, userId } }, create: { flagId, userId, assignedById: user.id }, update: {} });
  await audit(user.id, 'flag.assign', `flag:${flagId}`, { userId });
  await notify([userId], { type: 'ASSIGNED', title: userId === user.id ? `You took “${flag.title}” (${flag.patientId})` : `${user.name ?? user.email} asked you to look at “${flag.title}” (${flag.patientId})`, href: `/flags/${flagId}`, actorId: user.id });
  revalidatePath(`/flags/${flagId}`);
}

export async function unassignFlag(formData: FormData) {
  const user = await requireAuth('NURSE');
  const flagId = String(formData.get('flagId'));
  const userId = String(formData.get('userId'));
  await prisma.flagAssignee.deleteMany({ where: { flagId, userId } });
  await audit(user.id, 'flag.unassign', `flag:${flagId}`, { userId });
  revalidatePath(`/flags/${flagId}`);
}

// ------------------------------------------------------------------ patients
export async function requestSummary(formData: FormData) {
  const user = await requireAuth('NURSE');
  const patientId = String(formData.get('patientId'));
  await enqueueSummary({ patientId, userId: user.id });
  await audit(user.id, 'summary.request', `patient:${patientId}`);
  redirect(`/patients/${patientId}/summary?generating=1`);
}

export async function reevaluatePatient(formData: FormData) {
  const user = await requireAuth('NURSE');
  const patientId = String(formData.get('patientId'));
  const r = await runRules({ patientIds: [patientId], actorId: user.id });
  invalidateShellCache();
  revalidatePath(`/patients/${patientId}`);
  redirect(`/patients/${patientId}?rules=${r.opened + r.reopened}-${r.resolved}`);
}

export async function extractPatientNotes(formData: FormData) {
  const user = await requireAuth('NURSE');
  const patientId = String(formData.get('patientId'));
  await enqueueExtraction({ patientId });
  await audit(user.id, 'extraction.request', `patient:${patientId}`);
  redirect(`/patients/${patientId}?tab=notes&extracting=1`);
}

export async function reviewQuestionnaire(formData: FormData) {
  const user = await requireAuth('NURSE');
  const id = String(formData.get('id'));
  const q = await prisma.questionnaireResponse.update({ where: { id }, data: { reviewedAt: new Date() }, select: { patientId: true } });
  await audit(user.id, 'pro.review', `questionnaire:${id}`, { patientId: q.patientId });
  invalidateShellCache();
  revalidatePath('/today');
  revalidatePath(`/patients/${q.patientId}`);
}

export async function saveView(formData: FormData) {
  const user = await requireAuth('NURSE');
  const name = String(formData.get('name') ?? '').trim().slice(0, 60);
  const scope = z.enum(['worklist', 'patients']).parse(formData.get('scope'));
  const query = String(formData.get('query') ?? '').slice(0, 1000);
  if (name) await prisma.savedView.create({ data: { userId: user.id, scope, name, query } });
  revalidatePath(`/${scope}`);
}

export async function deleteView(formData: FormData) {
  const user = await requireAuth('NURSE');
  await prisma.savedView.deleteMany({ where: { id: String(formData.get('id')), userId: user.id } });
  revalidatePath('/worklist');
  revalidatePath('/patients');
}

// ------------------------------------------------------------------ rule versions
const VERSION = /^\d+\.\d+\.\d+(-[a-z0-9.]+)?$/;

/** A new draft version, starting from the active one (or a given version), or from the repository's shipped configuration. */
export async function createRuleDraft(formData: FormData) {
  const user = await requireAuth('CLINICIAN');
  if (formData.get('source') === 'repository') {
    // The repository file (config/rules) ships rule improvements as an unapproved draft: it goes
    // through the same backtest and two-person approval as any other change.
    const yaml = defaultRulesetYaml();
    const meta = parseRulesetYaml(yaml).ruleset;
    const version = meta.version;
    const existing = await prisma.ruleSet.findUnique({ where: { version } });
    if (existing) redirect(`/rules/versions/${existing.id}`);
    const rs = await prisma.ruleSet.create({ data: { version, status: 'DRAFT', yaml, authorId: user.id, changelog: meta.change_note ?? '' } });
    await audit(user.id, 'ruleset.draft', `ruleset:${rs.id}`, { version, from: 'repository' });
    redirect(`/rules/versions/${rs.id}`);
  }
  const from = await prisma.ruleSet.findFirst({ where: formData.get('from') ? { id: String(formData.get('from')) } : { status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } });
  if (!from) redirect('/rules');
  const [maj, min] = from.version.split(/[.-]/).map(Number);
  let version = `${maj}.${(min ?? 0) + 1}.0-draft`;
  for (let i = 1; await prisma.ruleSet.findUnique({ where: { version } }); i++) version = `${maj}.${(min ?? 0) + 1 + i}.0-draft`;
  const yaml = from.yaml.replace(/version: "[^"]+"/g, `version: "${version}"`);
  const rs = await prisma.ruleSet.create({ data: { version, status: 'DRAFT', yaml, authorId: user.id, changelog: '' } });
  await audit(user.id, 'ruleset.draft', `ruleset:${rs.id}`, { version, from: from.version });
  redirect(`/rules/versions/${rs.id}`);
}

export async function saveRuleDraft(formData: FormData) {
  const user = await requireAuth('CLINICIAN');
  const id = String(formData.get('id'));
  const rs = await prisma.ruleSet.findUniqueOrThrow({ where: { id } });
  if (rs.status !== 'DRAFT' && rs.status !== 'REJECTED') redirect(`/rules/versions/${id}?error=${encodeURIComponent('Only a draft can be edited.')}`);
  const yaml = String(formData.get('yaml') ?? '').replace(/\r\n/g, '\n');
  const changelog = String(formData.get('changelog') ?? '').trim().slice(0, 4000);
  try {
    const cfg = parseRulesetYaml(yaml);
    if (!VERSION.test(cfg.ruleset.version)) throw new Error('ruleset.version must look like 1.2.0-draft');
    if (cfg.ruleset.version !== rs.version && (await prisma.ruleSet.findUnique({ where: { version: cfg.ruleset.version } }))) throw new Error(`Version ${cfg.ruleset.version} already exists.`);
    await prisma.ruleSet.update({ where: { id }, data: { yaml, version: cfg.ruleset.version, changelog, status: 'DRAFT', backtest: undefined } });
  } catch (e) {
    redirect(`/rules/versions/${id}?error=${encodeURIComponent((e as Error).message.slice(0, 400))}`);
  }
  await audit(user.id, 'ruleset.save', `ruleset:${id}`, { chars: yaml.length });
  await enqueueBacktest({ ruleSetId: id });
  redirect(`/rules/versions/${id}?saved=1`);
}

export async function backtestRuleDraft(formData: FormData) {
  const user = await requireAuth('CLINICIAN');
  const id = String(formData.get('id'));
  await enqueueBacktest({ ruleSetId: id });
  await audit(user.id, 'ruleset.backtest_request', `ruleset:${id}`);
  redirect(`/rules/versions/${id}?backtesting=1`);
}

export async function submitRuleDraft(formData: FormData) {
  const user = await requireAuth('CLINICIAN');
  const id = String(formData.get('id'));
  const rs = await prisma.ruleSet.update({ where: { id }, data: { status: 'IN_REVIEW', submittedAt: new Date() } });
  await audit(user.id, 'ruleset.submit', `ruleset:${id}`, { version: rs.version });
  const leads = await prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['CLINICAL_LEAD', 'ADMIN'] }, id: { not: user.id } }, select: { id: true } });
  await notify(leads.map((l) => l.id), { type: 'RULESET_REVIEW', title: `Rule set ${rs.version} waits for clinical approval`, body: rs.changelog?.slice(0, 200) || undefined, href: `/rules/versions/${id}`, actorId: user.id });
  invalidateShellCache();
  redirect(`/rules/versions/${id}?saved=submitted`);
}

/**
 * Approve (and activate) or return a version. Two-person rule: a clinical lead who is not its
 * author. Approval marks it clinically validated, makes it the active set, retires the previous
 * one and re-runs the rules over the cohort, so every new flag carries the new version.
 */
export async function decideRuleSet(formData: FormData) {
  const user = await requireAuth('CLINICAL_LEAD');
  const id = String(formData.get('id'));
  const decision = z.enum(['approve', 'return']).parse(formData.get('decision'));
  const note = String(formData.get('note') ?? '').trim().slice(0, 2000) || null;
  const rs = await prisma.ruleSet.findUniqueOrThrow({ where: { id } });
  if (rs.status !== 'IN_REVIEW') redirect(`/rules/versions/${id}?error=${encodeURIComponent('Only a version in review can be decided.')}`);
  if (rs.authorId === user.id) redirect(`/rules/versions/${id}?error=${encodeURIComponent('Two-person rule: another clinical lead must approve a version you authored.')}`);
  if (decision === 'return') {
    await prisma.ruleSet.update({ where: { id }, data: { status: 'REJECTED', approverId: user.id, decidedAt: new Date(), reviewNote: note } });
  } else {
    await prisma.$transaction([
      prisma.ruleSet.updateMany({ where: { status: 'ACTIVE' }, data: { status: 'RETIRED' } }),
      prisma.ruleSet.update({ where: { id }, data: { status: 'ACTIVE', clinicallyValidated: user.role === 'CLINICAL_LEAD', approverId: user.id, decidedAt: new Date(), activatedAt: new Date(), reviewNote: note } }),
    ]);
    clearActiveRulesetCache();
    await enqueueRules({ reason: `ruleset ${rs.version} activated` });
  }
  await audit(user.id, `ruleset.${decision}`, `ruleset:${id}`, { version: rs.version, note });
  if (rs.authorId) await notify([rs.authorId], { type: 'RULESET_DECIDED', title: `Rule set ${rs.version} was ${decision === 'approve' ? 'approved and activated' : 'returned'}`, body: note ?? undefined, href: `/rules/versions/${id}`, actorId: user.id });
  invalidateShellCache();
  revalidatePath('/rules');
  redirect(`/rules/versions/${id}?saved=${decision}`);
}

// ------------------------------------------------------------------ synthetic data (admin)
export async function regenerateCohortAction(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const size = z.coerce.number().int().min(50).max(5000).parse(formData.get('size'));
  const seed = z.coerce.number().int().min(1).max(2 ** 31 - 1).parse(formData.get('seed'));
  if (String(formData.get('confirm') ?? '') !== 'REGENERATE') redirect(`/admin/data?error=${encodeURIComponent('Type REGENERATE to confirm.')}`);
  await enqueueCohort({ size, seed, userId: admin.id });
  await audit(admin.id, 'cohort.regenerate_request', 'patients:all', { size, seed });
  redirect('/admin/data?queued=1');
}

export async function reanchorCohortAction() {
  const admin = await requireAuth('ADMIN');
  const lag = await cohortLagDays();
  await reanchorCohort(lag, admin.id);
  await enqueueRules({ reason: 'reanchor' });
  redirect(`/admin/data?reanchored=${lag}`);
}

export async function primeDemoAction() {
  const admin = await requireAuth('ADMIN');
  await enqueuePrime(admin.id);
  await audit(admin.id, 'demo.prime_request', 'patients:cohort');
  redirect('/admin/data?primed=1');
}

export async function runRulesNow() {
  const user = await requireAuth('CLINICIAN');
  await enqueueRules({ reason: 'manual' });
  await audit(user.id, 'rules.run_request', 'patients:cohort');
  redirect('/rules?queued=1');
}

// ------------------------------------------------------------------ patient portal
/** A patient submits a questionnaire or diary entry; it lands in the clinical timeline as patient-reported data. */
export async function submitQuestionnaire(formData: FormData) {
  const user = await requireAuth('PATIENT');
  if (!user.patientId || !(await getSetting<boolean>('features.patientPortal'))) redirect('/me');
  const kind = z.enum(Object.keys(QUESTIONNAIRES) as [QuestionnaireKind, ...QuestionnaireKind[]]).parse(formData.get('kind'));
  const answers = Object.fromEntries([...formData.entries()].filter(([k]) => k.startsWith('q_')).map(([k, v]) => [k.slice(2), String(v)]));
  const note = String(formData.get('note') ?? '').trim().slice(0, 1000) || null;
  const scored = scoreQuestionnaire(kind, answers);
  if (scored.error) redirect(`/me/questionnaires/${kind}?error=${encodeURIComponent(scored.error)}`);
  const now = new Date();
  const q = await prisma.questionnaireResponse.create({ data: { patientId: user.patientId, kind, answers: answers as Prisma.InputJsonValue, scores: scored.scores as Prisma.InputJsonValue, note, submittedAt: now } });
  if (scored.observations.length) {
    await prisma.observation.createMany({ data: scored.observations.map((o) => ({ patientId: user.patientId!, observedAt: now, category: 'pro', code: o.code, valueNum: o.value, unit: o.unit, source: 'patient_portal', provenance: 'patient_reported', questionnaireId: q.id })) });
  }
  await audit(user.id, 'pro.submit', `questionnaire:${q.id}`, { kind, patientId: user.patientId });
  const p = await prisma.patient.findUnique({ where: { id: user.patientId }, select: { primaryClinicianId: true, givenName: true, familyName: true } });
  const nurses = await prisma.user.findMany({ where: { role: 'NURSE', status: 'ACTIVE' }, select: { id: true } });
  await notify([p?.primaryClinicianId, ...nurses.map((n) => n.id)], { type: 'PRO_SUBMITTED', title: `${p?.givenName} ${p?.familyName} submitted ${QUESTIONNAIRES[kind].title.toLowerCase()}`, body: scored.summary, href: `/patients/${user.patientId}#e-${q.id}` });
  invalidateShellCache();
  revalidatePath('/me', 'layout');
  redirect(`/me?submitted=${kind}`);
}
