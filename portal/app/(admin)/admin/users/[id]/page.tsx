import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { Shield, KeyRound, ShieldOff, UserX, UserCheck, Trash2, Activity, Mail, CalendarDays, LogIn, UserRound, Save, Copy } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { setUserRole, setUserStatus, setUserName, sendResetLink, resetUserMfa, deleteInvite } from '@/app/actions';
import { Badge, Breadcrumbs, SectionPanel, crumbText } from '@/components/ui';
import { Avatar } from '@/components/avatar';
import { Toast } from '@/components/toast';
import { CopyButton } from '@/components/copy-button';
import { ROLES, roleLabel } from '@/lib/roles';
import { userState, STATUS_BADGE } from '@/lib/user-state';
import { auditLabel, auditHref } from '@/lib/audit-label';
import { Ago, When } from '@/components/when';

const SAVED: Record<string, string> = { role: 'Role changed.', name: 'Name saved.', activated: 'Account reactivated.', deactivated: 'Account deactivated. They are signed out and cannot sign in.', mfa: 'Two-factor sign-in reset. They set it up again at their next sign-in.' };
const ERRORS: Record<string, string> = { self: 'You cannot deactivate your own account.', selfRole: 'You cannot change your own role. Ask another admin.', lastAdmin: 'This is the last active admin. Make someone else an admin first.', notInvite: 'Only an invite that was never accepted can be deleted. Deactivate this account instead.', patientRole: 'A patient account stays a patient account. Invite staff separately.' };

/** One member: who they are, their access, and every admin action on the account in one place. */
export default async function UserPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string; created?: string }> }) {
  const [{ id }, sp, me] = await Promise.all([params, searchParams, requireAuth('ADMIN')]);
  const u = await prisma.user.findUnique({
    where: { id },
    include: { _count: { select: { comments: { where: { deletedAt: null } }, reviewedFlags: true, careTeam: true, auditEntries: true, assignments: true } } },
  });
  if (!u) notFound();
  const [inviter, recent] = await Promise.all([
    u.invitedById ? prisma.user.findUnique({ where: { id: u.invitedById }, select: { name: true, email: true } }) : null,
    prisma.auditLog.findMany({ where: { actorId: id }, orderBy: { at: 'desc' }, take: 12, select: { id: true, action: true, target: true, at: true } }),
  ]);
  let flash: { email: string; link: string; emailed: boolean } | null = null;
  if (sp.created) {
    try { flash = JSON.parse((await cookies()).get('clinical_flash')?.value ?? 'null'); } catch { flash = null; }
  }
  const st = userState(u);
  const self = u.id === me.id;
  const invite = st === 'invited';
  const hid = <input type="hidden" name="id" value={u.id} />;
  return (
    <>
      <Breadcrumbs crumbs={[{ label: 'Users', href: '/admin/users' }, { label: crumbText(u.name ?? u.email) }]} />
      {sp.saved && SAVED[sp.saved] && <Toast>{SAVED[sp.saved]}</Toast>}
      {sp.error && <Toast variant="error">{ERRORS[sp.error] ?? 'That did not work.'}</Toast>}

      <div className="max-w-3xl space-y-6">
        <section className="panel p-5">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar user={u} size={64} />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-xl font-semibold">{u.name ?? u.email}{self && <span className="ml-2 text-sm font-normal text-muted-foreground">(you)</span>}</h1>
              <p className="truncate text-sm text-muted-foreground">{u.email}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5"><Badge cls={STATUS_BADGE[st]}>{st}</Badge><Badge cls="bg-muted text-muted-foreground">{roleLabel(u.role)}</Badge>{u.mfaEnabled && <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">2FA on</Badge>}{u.patientId && <Link href={`/patients/${u.patientId}/edit`} className="text-xs text-primary hover:underline">Patient record {u.patientId}</Link>}</div>
            </div>
          </div>
          {flash && (
            <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{invite ? 'Invite' : 'Password reset'} link{flash.emailed ? ', also emailed to them' : ''}. Shown once.</span>
                <CopyButton text={flash.link} label="Copy link" />
              </div>
              <code className="mt-2 block break-all rounded bg-muted px-1.5 py-1 text-xs">{flash.link}</code>
              <p className="mt-1 text-xs text-muted-foreground">Single use. Invites expire in 7 days, resets in 24 hours. If it was not emailed, share it over a secure channel.</p>
            </div>
          )}
          <dl className="mt-4 grid gap-3 border-t border-border pt-4 text-sm sm:grid-cols-3">
            <div><dt className="label flex items-center gap-1"><CalendarDays className="h-3 w-3" />Joined</dt><dd className="mt-0.5"><When date={u.createdAt} />{inviter && <span className="block text-xs text-muted-foreground">invited by {inviter.name ?? inviter.email}</span>}</dd></div>
            <div><dt className="label flex items-center gap-1"><LogIn className="h-3 w-3" />Last sign-in</dt><dd className="mt-0.5">{u.lastLoginAt ? <Ago date={u.lastLoginAt} /> : 'Never'}{u.lastLoginAt && <When date={u.lastLoginAt} time className="block text-xs text-muted-foreground" />}</dd></div>
            <div><dt className="label flex items-center gap-1"><Activity className="h-3 w-3" />Activity</dt><dd className="mt-0.5">{u._count.careTeam} patients in care · {u._count.reviewedFlags} flags reviewed · {u._count.comments} comments · {u._count.assignments} assigned</dd></div>
          </dl>
        </section>

        <SectionPanel icon={UserRound} title="Name and role" text="The name teammates see, and what this person can do in Savel Clinical.">
          <div className="grid gap-4 sm:grid-cols-2">
            <form action={setUserName} className="space-y-2">{hid}
              <label className="label" htmlFor="name">Name</label>
              <div className="flex gap-2"><input id="name" className="input" name="name" defaultValue={u.name ?? ''} maxLength={80} placeholder="Full name" /><button className="btn"><Save className="h-4 w-4" />Save</button></div>
            </form>
            <form action={setUserRole} className="space-y-2">{hid}
              <label className="label" htmlFor="role">Role</label>
              <div className="flex gap-2">
                <select id="role" className="input" name="role" defaultValue={u.role} disabled={self || u.role === 'PATIENT'}>{ROLES.filter((r) => (u.role === 'PATIENT') === (r.role === 'PATIENT')).map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}</select>
                <button className="btn" disabled={self || u.role === 'PATIENT'}><Shield className="h-4 w-4" />Change</button>
              </div>
              <p className="text-xs text-muted-foreground">{self ? 'Another admin changes your role.' : <>{ROLES.find((r) => r.role === u.role)?.summary} <Link className="text-primary hover:underline" href="/guide/roles">See all permissions</Link></>}</p>
            </form>
          </div>
        </SectionPanel>

        <SectionPanel icon={KeyRound} title="Sign-in" text={invite ? 'They have not set a password yet. Send a fresh invite link if theirs expired or was lost.' : 'Send a link to set a new password, or clear two-factor sign-in if they lost their authenticator.'}>
          <div className="flex flex-wrap gap-2">
            <form action={sendResetLink} className="flex flex-wrap items-center gap-2">{hid}
              <button className="btn" name="sendEmail" value="1"><Mail className="h-4 w-4" />{invite ? 'Email a new invite link' : 'Email a reset link'}</button>
              <button className="btn"><Copy className="h-4 w-4" />{invite ? 'Create invite link to copy' : 'Create reset link to copy'}</button>
            </form>
            {u.mfaEnabled && !self && <form action={resetUserMfa}>{hid}<button className="btn"><ShieldOff className="h-4 w-4" />Reset two-factor</button></form>}
          </div>
        </SectionPanel>

        {!self && (
          <SectionPanel icon={st === 'deactivated' ? UserCheck : UserX} title="Access" text={invite ? 'Delete this invite if it was sent by mistake. Nothing else refers to it.' : st === 'deactivated' ? 'This account cannot sign in. Reactivate it to restore access.' : 'Deactivating signs them out straight away and blocks sign-in. Their comments, decisions and audit history stay attributed to them.'}>
            <div className="flex flex-wrap gap-2">
              {st === 'deactivated'
                ? <form action={setUserStatus}>{hid}<button className="btn btn-primary" name="status" value="ACTIVE"><UserCheck className="h-4 w-4" />Reactivate</button></form>
                : !invite && <form action={setUserStatus}>{hid}<button className="btn btn-danger" name="status" value="DISABLED"><UserX className="h-4 w-4" />Deactivate</button></form>}
              {invite && <form action={deleteInvite}>{hid}<button className="btn btn-danger"><Trash2 className="h-4 w-4" />Delete invite</button></form>}
            </div>
          </SectionPanel>
        )}

        <SectionPanel icon={Activity} title="Recent activity" text="What this member did most recently.">
          {recent.length ? (
            <ul className="divide-y divide-border text-sm">
              {recent.map((r) => {
                const href = auditHref(r.target);
                const own = r.target === `user:${u.id}`; // their own account: nothing to link to
                return (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{auditLabel(r.action)}{href && !own && <> · <Link className="text-primary hover:underline" href={href}>open</Link></>}</span>
                    <span className="text-xs text-muted-foreground"><Ago date={r.at} /></span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Nothing yet.</p>}
          {u._count.auditEntries > recent.length && <Link className="mt-2 inline-block text-sm text-primary hover:underline" href={`/admin/audit?actor=${u.id}`}>All {u._count.auditEntries} entries in the audit log</Link>}
        </SectionPanel>
      </div>
    </>
  );
}
