'use server';

/**
 * Platform server actions (forked from erena.fyi app/actions.ts @462c769: users, knowledge base,
 * account security, configuration, profile, notifications, prompts, schedules, profile photo).
 * Clinical actions (flags, rules, patients, patient portal) live in clinical/actions.ts.
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { validTimeZone } from '@/lib/datetime';
import { prisma } from '@/lib/prisma';
import { signOut, updateSession } from '@/lib/auth';
import type { DemoRequest } from '@/lib/demo';
import { requireAuth } from '@/lib/require-auth';
import { invalidateShellCache } from '@/lib/shell';
import { promptDef, checkOverride, clearPromptCache } from '@/lib/prompts';
import '@/clinical/prompts'; // registers the clinical prompts savePrompt/resetPrompt look up
import { photoProblem, processPhoto, photoUrl } from '@/lib/photo';
import { audit } from '@/lib/audit';
import { config as appConfig } from '@/lib/config';
import { decryptSecret, encryptSecret, newSecret, verifyTotp } from '@/lib/mfa';
import { createSetPasswordLink, findValidToken } from '@/lib/auth-tokens';
import { sendEmail } from '@/lib/email';
import { SETTINGS, validate, saveSettings, resetSetting } from '@/lib/settings';
import { configGroupById } from '@/lib/config-groups';
import { availableModels } from '@/lib/spend';
import { applySchedules, simpleCron } from '@/lib/schedules';
import { QUEUES, queue, enqueueBrief, enqueueEval, enqueueKb, enqueueRules } from '@/lib/queue';
import type { Role } from '@/generated/prisma/client';

// Staff only: a patient account always belongs to a patient record, so it is invited from that record (clinical/patient-actions.ts).
const ROLE_INPUT = z.enum(['NURSE', 'CLINICIAN', 'CLINICAL_LEAD', 'ADMIN']);

export async function logout() {
  await signOut({ redirectTo: '/login' });
}

// ------------------------------------------------------------------ evaluation
export async function runEvaluation() {
  const user = await requireAuth('CLINICIAN');
  await enqueueEval({ triggeredById: user.id });
  await audit(user.id, 'eval.run');
  redirect('/eval?queued=1');
}


// ------------------------------------------------------------------ users
export async function createUser(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const email = z.email().parse(String(formData.get('email') ?? '').trim().toLowerCase());
  const name = String(formData.get('name') ?? '').trim() || null;
  const role = ROLE_INPUT.parse(formData.get('role')) as Role;
  if (await prisma.user.findUnique({ where: { email } })) redirect('/admin/users?error=exists');
  // No password is set or shared: the invitee chooses one through a one-time link.
  const user = await prisma.user.create({ data: { email, name, role, invitedById: admin.id } });
  const link = await createSetPasswordLink(user.id, 'INVITE');
  const emailed = formData.get('sendEmail') ? (await sendEmail(email, 'You are invited to Savel Clinical', `Hello${name ? ` ${name}` : ''},\n\nYou have been invited to Savel Clinical as ${role.toLowerCase()}.\n\nSet your password here (valid for 7 days): ${link}\n\nIf you did not expect this, ignore this email.`)).sent : false;
  await audit(admin.id, 'user.create', `user:${user.id}`, { email, role, emailed });
  // Show the link once via a short-lived httpOnly cookie, not the URL (history, proxy logs).
  (await cookies()).set('clinical_flash', JSON.stringify({ email, link, emailed }), { httpOnly: true, sameSite: 'strict', maxAge: 300, path: '/admin/users' });
  redirect(`/admin/users/${user.id}?created=1`);
}

export async function sendResetLink(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: { email: true, passwordHash: true } });
  const invite = !user.passwordHash;
  const link = await createSetPasswordLink(id, invite ? 'INVITE' : 'RESET');
  const emailed = formData.get('sendEmail')
    ? (await sendEmail(user.email, invite ? 'You are invited to Savel Clinical' : 'Reset your Savel Clinical password', invite ? `You have been invited to Savel Clinical.\n\nSet your password here (valid for 7 days): ${link}\n\nIf you did not expect this, ignore this email.` : `Set a new password here (valid for 24 hours): ${link}\n\nIf you did not ask for this, tell your administrator.`)).sent
    : false;
  await audit(admin.id, invite ? 'user.invite_link' : 'user.reset_link', `user:${id}`, { emailed });
  (await cookies()).set('clinical_flash', JSON.stringify({ email: user.email, link, emailed }), { httpOnly: true, sameSite: 'strict', maxAge: 300, path: '/admin/users' });
  redirect(`/admin/users/${id}?created=1`);
}

/** Public: complete an invite or reset with the one-time link. */
export async function setPasswordWithToken(formData: FormData) {
  const token = String(formData.get('token') ?? '');
  const password = String(formData.get('password') ?? '');
  const row = await findValidToken(token);
  if (!row) redirect('/set-password?error=invalid');
  if (password.length < 12) redirect(`/set-password?token=${encodeURIComponent(token)}&error=short`);
  await prisma.$transaction([
    prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await bcrypt.hash(password, 12) } }),
    prisma.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
  ]);
  await audit(row.userId, `user.password_set_${row.purpose.toLowerCase()}`, `user:${row.userId}`);
  redirect('/login?set=1');
}

/** Daily brief and weekly digest emails are chosen separately (`kind` = daily | weekly). */
export async function setEmailBriefs(formData: FormData) {
  const user = await requireAuth('NURSE');
  const on = formData.get('on') === '1';
  const weekly = formData.get('kind') === 'weekly';
  await prisma.user.update({ where: { id: user.id }, data: weekly ? { emailWeeklyBrief: on } : { emailBriefs: on } });
  await audit(user.id, weekly ? 'user.email_weekly_brief' : 'user.email_briefs', `user:${user.id}`, { on });
  revalidatePath('/settings', 'layout');
}

/** The last active admin cannot be demoted or disabled, so the platform always has someone to run it. */
async function isLastAdmin(id: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id }, select: { role: true, status: true } });
  if (u?.role !== 'ADMIN' || u.status !== 'ACTIVE') return false;
  return (await prisma.user.count({ where: { role: 'ADMIN', status: 'ACTIVE' } })) <= 1;
}

export async function setUserRole(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  if (id === admin.id) redirect(`/admin/users/${id}?error=selfRole`);
  const role = ROLE_INPUT.parse(formData.get('role')) as Role;
  // A patient account stays a patient account (it is tied to their record); staff are invited separately.
  if ((await prisma.user.findUniqueOrThrow({ where: { id }, select: { role: true } })).role === 'PATIENT') redirect(`/admin/users/${id}?error=patientRole`);
  if (role !== 'ADMIN' && (await isLastAdmin(id))) redirect(`/admin/users/${id}?error=lastAdmin`);
  await prisma.user.update({ where: { id }, data: { role } });
  await audit(admin.id, 'user.role', `user:${id}`, { role });
  redirect(`/admin/users/${id}?saved=role`);
}

export async function setUserStatus(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  if (id === admin.id) redirect(`/admin/users/${id}?error=self`);
  const status = z.enum(['ACTIVE', 'DISABLED']).parse(formData.get('status'));
  if (status === 'DISABLED' && (await isLastAdmin(id))) redirect(`/admin/users/${id}?error=lastAdmin`);
  // requireAuth() checks the status on every request, so a deactivated member is signed out at once.
  await prisma.user.update({ where: { id }, data: { status } });
  await audit(admin.id, 'user.status', `user:${id}`, { status });
  redirect(`/admin/users/${id}?saved=${status === 'ACTIVE' ? 'activated' : 'deactivated'}`);
}

export async function setUserName(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const name = String(formData.get('name') ?? '').trim().slice(0, 80) || null;
  await prisma.user.update({ where: { id }, data: { name } });
  await audit(admin.id, 'user.name', `user:${id}`, { name });
  redirect(`/admin/users/${id}?saved=name`);
}

/**
 * Delete only an invite that was never accepted: such an account has done nothing, so nothing in
 * the record points to it. Anyone who has signed in is deactivated instead, which keeps the audit
 * log, comments and decisions attributable.
 */
export async function deleteInvite(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  const u = await prisma.user.findUniqueOrThrow({ where: { id }, select: { email: true, passwordHash: true, lastLoginAt: true } });
  if (id === admin.id || u.passwordHash || u.lastLoginAt) redirect(`/admin/users/${id}?error=notInvite`);
  await prisma.user.delete({ where: { id } });
  await audit(admin.id, 'user.invite_delete', `user:${id}`, { email: u.email });
  redirect('/admin/users?saved=deleted');
}

// ------------------------------------------------------------------ knowledge base
const KbForm = z.object({
  title: z.string().trim().min(3),
  kind: z.enum(['GUIDELINE', 'PRODUCT_INFO', 'LITERATURE', 'REFERENCE', 'UPLOAD']),
  license: z.string().trim().optional(),
  tier: z.coerce.number().int().min(1).max(3),
  citation: z.string().trim().optional(),
  rationale: z.string().trim().optional(),
});

export async function addKnowledge(formData: FormData) {
  const user = await requireAuth('CLINICIAN');
  const f = KbForm.safeParse(Object.fromEntries(formData));
  if (!f.success) redirect('/knowledge?error=form');
  const url = String(formData.get('url') ?? '').trim() || null;
  let text = String(formData.get('text') ?? '').trim();
  const file = formData.get('file');
  if (file instanceof File && file.size > 0) {
    const res = await fetch(`${appConfig.pyUrl()}/extract-pdf`, { method: 'POST', body: Buffer.from(await file.arrayBuffer()), signal: AbortSignal.timeout(5 * 60_000) });
    const body = (await res.json()) as { item?: { text: string }; error?: string };
    if (!body.item?.text) redirect(`/knowledge?error=pdf&msg=${encodeURIComponent(body.error ?? 'no text in PDF')}`);
    text = body.item.text;
  }
  if (!url && !text) redirect('/knowledge?error=content');
  const doc = await prisma.kbDocument.create({
    data: { title: f.data.title, kind: f.data.kind, reliabilityTier: f.data.tier, citation: f.data.citation || null, license: f.data.license || null, tierRationale: f.data.rationale || null, url, text, addedById: user.id, status: 'PENDING' },
  });
  await enqueueKb({ documentId: doc.id });
  await audit(user.id, 'kb.add', `kb:${doc.id}`, { title: doc.title, url, kind: doc.kind });
  redirect(`/knowledge/${doc.id}`);
}

export async function reingestKnowledge(formData: FormData) {
  const user = await requireAuth('CLINICIAN');
  const id = String(formData.get('id'));
  await prisma.kbDocument.update({ where: { id }, data: { status: 'PENDING', error: null } });
  await enqueueKb({ documentId: id });
  await audit(user.id, 'kb.reingest', `kb:${id}`);
  redirect(`/knowledge/${id}`);
}

// ------------------------------------------------------------------ account security
export async function changePassword(formData: FormData) {
  const user = await requireAuth('ANY');
  const current = String(formData.get('current') ?? '');
  const next = String(formData.get('next') ?? '');
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  if (!row.passwordHash || !(await bcrypt.compare(current, row.passwordHash))) redirect('/settings/security?pw=wrong');
  if (next.length < 12) redirect('/settings/security?pw=short');
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(next, 12) } });
  await audit(user.id, 'user.password_change', `user:${user.id}`);
  redirect('/settings/security?pw=ok');
}

/** Step 1: generate a secret (stored encrypted, not yet enabled). */
export async function startMfa() {
  const user = await requireAuth('ANY');
  await prisma.user.update({ where: { id: user.id }, data: { mfaSecret: encryptSecret(newSecret()), mfaEnabled: false } });
  redirect('/settings/security?mfa=setup');
}

/** Step 2: confirm with a code from the authenticator app. */
export async function confirmMfa(formData: FormData) {
  const user = await requireAuth('ANY');
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { mfaSecret: true } });
  if (!row.mfaSecret || !verifyTotp(decryptSecret(row.mfaSecret), String(formData.get('code') ?? ''))) redirect('/settings/security?mfa=badcode');
  await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true } });
  await audit(user.id, 'user.mfa_enable', `user:${user.id}`);
  redirect('/settings/security?mfa=on');
}

export async function disableMfa(formData: FormData) {
  const user = await requireAuth('ANY');
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { mfaSecret: true } });
  if (!row.mfaSecret || !verifyTotp(decryptSecret(row.mfaSecret), String(formData.get('code') ?? ''))) redirect('/settings/security?mfa=badcode');
  await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecret: null } });
  await audit(user.id, 'user.mfa_disable', `user:${user.id}`);
  redirect('/settings/security?mfa=off');
}

/** Admin: clear a user's two-factor (lost device). */
export async function resetUserMfa(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const id = String(formData.get('id'));
  await prisma.user.update({ where: { id }, data: { mfaEnabled: false, mfaSecret: null } });
  await audit(admin.id, 'user.mfa_reset', `user:${id}`);
  redirect(`/admin/users/${id}?saved=mfa`);
}

// ------------------------------------------------------------------ platform configuration
export async function saveConfig(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const group = configGroupById(String(formData.get('group') ?? ''))?.id;
  if (!group) redirect('/admin/config');
  const models = await availableModels();
  const defs = SETTINGS.filter((d) => d.group === group);
  const values: Record<string, string | boolean> = {};
  try {
    for (const d of defs) values[d.key] = validate(d, formData.get(d.key), models);
  } catch (e) {
    redirect(`/admin/config/${group.toLowerCase()}?error=${encodeURIComponent((e as Error).message)}`);
  }
  await saveSettings(values, admin.id);
  await audit(admin.id, 'config.update', `config:${group}`, values);
  redirect(`/admin/config/${group.toLowerCase()}?saved=1`);
}

export async function resetConfig(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = String(formData.get('key'));
  await resetSetting(key);
  if (key.startsWith('schedule.')) await applySchedules();
  await audit(admin.id, 'config.reset', `config:${key}`);
  const group = configGroupById(String(formData.get('group') ?? ''));
  redirect(`/admin/config/${group?.slug ?? 'models'}?saved=reset`);
}

export async function updateProfile(formData: FormData) {
  const user = await requireAuth('ANY');
  const name = String(formData.get('name') ?? '').trim().slice(0, 80) || null;
  const title = user.role === 'PATIENT' ? null : String(formData.get('title') ?? '').trim().slice(0, 60) || null;
  const locale = z.enum(['en', 'sv']).catch('en').parse(formData.get('locale'));
  await prisma.user.update({ where: { id: user.id }, data: { name, title, locale } });
  await audit(user.id, 'user.profile', `user:${user.id}`, { name, title, locale });
  revalidatePath('/', 'layout');
  redirect('/settings/profile?saved=1');
}


/** Date & time preferences: a timezone (empty: the browser's), a date format and a clock. */
export async function updateDatePrefs(formData: FormData) {
  const user = await requireAuth('ANY');
  const f = z.object({
    timezone: z.string().trim().max(64).optional(),
    dateFormat: z.enum(['iso', 'eu', 'us']),
    timeFormat: z.enum(['24', '12']),
  }).parse({ timezone: String(formData.get('timezone') ?? '') || undefined, dateFormat: formData.get('dateFormat'), timeFormat: formData.get('timeFormat') });
  const timezone = f.timezone ? validTimeZone(f.timezone) : null;
  if (f.timezone && !timezone) redirect(`/settings/profile?error=${encodeURIComponent('That timezone is not recognised.')}`);
  await prisma.user.update({ where: { id: user.id }, data: { timezone, dateFormat: f.dateFormat, timeFormat: f.timeFormat } });
  await audit(user.id, 'user.datePrefs', `user:${user.id}`, { timezone, dateFormat: f.dateFormat, timeFormat: f.timeFormat });
  // The layouts hand these preferences to every page: render them again, not just this page.
  revalidatePath('/', 'layout');
  redirect('/settings/profile?saved=datetime');
}

// ------------------------------------------------------------------ notifications
export async function markNotificationsRead(formData: FormData) {
  const user = await requireAuth();
  const id = String(formData.get('id') ?? '') || null;
  const r = await prisma.notification.updateMany({ where: { userId: user.id, readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } });
  await audit(user.id, 'notifications.read', `user:${user.id}`, { id, count: r.count });
  invalidateShellCache();
  revalidatePath('/', 'layout');
}

export async function setEmailNotifications(formData: FormData) {
  const user = await requireAuth('ANY');
  const on = formData.get('on') === '1';
  await prisma.user.update({ where: { id: user.id }, data: { emailNotifications: on } });
  await audit(user.id, 'user.email_notifications', `user:${user.id}`, { on });
  revalidatePath('/settings', 'layout');
}

// ------------------------------------------------------------------ prompts (Admin → Prompts)
export async function savePrompt(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = String(formData.get('key') ?? '');
  const def = promptDef(key);
  if (!def) redirect('/admin/prompts');
  const back = `/admin/prompts/${encodeURIComponent(key)}`;
  const template = String(formData.get('template') ?? '').replace(/\r\n/g, '\n').trim();
  const problem = checkOverride(def, template);
  if (problem) redirect(`${back}?error=${encodeURIComponent(problem)}`);
  // Saving the code default is a reset, so the prompt keeps following code updates.
  if (template === def.template.trim()) {
    await prisma.promptOverride.deleteMany({ where: { key } });
  } else {
    await prisma.promptOverride.upsert({ where: { key }, create: { key, template, updatedById: admin.id }, update: { template, updatedById: admin.id } });
  }
  clearPromptCache();
  await audit(admin.id, 'prompt.save', `prompt:${key}`, { chars: template.length, reset: template === def.template.trim() });
  // A gated prompt is measured straight away: both release gates must still pass.
  if (def.gated) await enqueueEval({ triggeredById: admin.id });
  redirect(`${back}?saved=${def.gated ? 'eval' : '1'}`);
}

export async function resetPrompt(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = String(formData.get('key') ?? '');
  const def = promptDef(key);
  if (!def) redirect('/admin/prompts');
  await prisma.promptOverride.deleteMany({ where: { key } });
  clearPromptCache();
  await audit(admin.id, 'prompt.reset', `prompt:${key}`);
  if (def.gated) await enqueueEval({ triggeredById: admin.id });
  redirect(`/admin/prompts/${encodeURIComponent(key)}?saved=${def.gated ? 'eval' : 'reset'}`);
}

// ------------------------------------------------------------------ schedules (Admin → Schedules)
export async function saveSchedule(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = z.enum(['rules', 'brief-weekly']).parse(formData.get('key'));
  const setting = key === 'rules' ? 'schedule.rules' : 'schedule.weeklyBrief';
  let cron: string;
  try {
    const custom = String(formData.get('cron') ?? '').trim();
    cron = custom || simpleCron(String(formData.get('time') ?? ''), key === 'brief-weekly' ? Number(formData.get('weekday')) : undefined);
    const def = SETTINGS.find((d) => d.key === setting)!;
    validate(def, cron, []);
  } catch (e) {
    redirect(`/admin/schedules?error=${encodeURIComponent((e as Error).message)}`);
  }
  await saveSettings({ [setting]: cron }, admin.id);
  await applySchedules();
  await audit(admin.id, 'schedule.save', `schedule:${key}`, { cron });
  redirect('/admin/schedules?saved=1');
}

/** Run a scheduled job once now. Briefs run outside the schedule are not emailed. */
export async function runSchedule(formData: FormData) {
  const admin = await requireAuth('ADMIN');
  const key = z.enum(['rules', 'brief-weekly']).parse(formData.get('key'));
  if (key === 'brief-weekly') await enqueueBrief({ kind: 'WEEKLY' });
  else await enqueueRules({ reason: 'manual' });
  await audit(admin.id, 'schedule.run', `schedule:${key}`);
  redirect(`/admin/schedules?ran=${key}`);
}


// ------------------------------------------------------------------ profile photo (Settings → Profile)
export async function uploadPhoto(formData: FormData) {
  const user = await requireAuth('ANY');
  const file = formData.get('photo') as File | null;
  const problem = photoProblem(file);
  if (problem) redirect(`/settings/profile?photoError=${encodeURIComponent(problem)}`);
  let processed: { large: Buffer; small: Buffer };
  try {
    processed = await processPhoto(Buffer.from(await file!.arrayBuffer()));
  } catch {
    redirect(`/settings/profile?photoError=${encodeURIComponent('That file could not be read as an image.')}`);
  }
  const large = new Uint8Array(processed.large);
  const small = new Uint8Array(processed.small);
  await prisma.$transaction([
    prisma.userPhoto.upsert({ where: { userId: user.id }, create: { userId: user.id, large, small }, update: { large, small } }),
    prisma.user.update({ where: { id: user.id }, data: { image: photoUrl(user.id) } }),
  ]);
  await audit(user.id, 'user.photo_set', `user:${user.id}`);
  revalidatePath('/', 'layout');
}

export async function removePhoto() {
  const user = await requireAuth('ANY');
  await prisma.$transaction([
    prisma.userPhoto.deleteMany({ where: { userId: user.id } }),
    prisma.user.update({ where: { id: user.id }, data: { image: null } }),
  ]);
  await audit(user.id, 'user.photo_remove', `user:${user.id}`);
  revalidatePath('/', 'layout');
}


// ------------------------------------------------------------------ background jobs (Admin → Jobs)
export async function retryJob(formData: FormData) {
  const user = await requireAuth('ADMIN');
  const { retryJob: retry, QUEUE_INFO } = await import('@/lib/jobs');
  const key = z.enum(Object.keys(QUEUE_INFO) as [keyof typeof QUEUE_INFO, ...(keyof typeof QUEUE_INFO)[]]).parse(formData.get('queue'));
  const id = z.string().min(1).max(200).parse(formData.get('id'));
  const ok = await retry(key, id);
  if (ok) await audit(user.id, 'job.retry', undefined, { queue: key, id });
  redirect(`/admin/jobs?retried=${ok ? 1 : 0}`);
}

/** Run every failed job in one queue again. */
export async function retryFailedJobs(formData: FormData) {
  const user = await requireAuth('ADMIN');
  const { QUEUE_INFO } = await import('@/lib/jobs');
  const key = z.enum(Object.keys(QUEUE_INFO) as [keyof typeof QUEUE_INFO, ...(keyof typeof QUEUE_INFO)[]]).parse(formData.get('queue'));
  const q = queue(QUEUES[key]);
  const n = await q.getJobCountByTypes('failed');
  if (n) {
    await q.retryJobs({ state: 'failed', count: 100 });
    await audit(user.id, 'job.retry_all', undefined, { queue: key, n });
  }
  redirect(`/admin/jobs?retried=${n}`);
}

/** Demo personas (lib/demo.ts): act as a synthetic account, or return to yourself. Validated in the jwt callback. */
export async function switchPersona(formData: FormData) {
  await requireAuth('ANY');
  const userId = String(formData.get('userId') ?? '');
  await updateSession({ demo: { op: 'switch', userId } } satisfies DemoRequest as never);
  invalidateShellCache();
  redirect('/start');
}

export async function returnFromPersona() {
  await requireAuth('ANY');
  await updateSession({ demo: { op: 'return' } } satisfies DemoRequest as never);
  redirect('/demo');
}
