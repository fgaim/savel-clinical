import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { Save, UserRound, Smartphone, Archive, ArchiveRestore, OctagonX, Trash2, History, Mail, Copy, Power, PowerOff } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { PageHeader, SectionPanel, Badge } from '@/components/ui';
import { Toast } from '@/components/toast';
import { Ago } from '@/components/when';
import { CopyButton } from '@/components/copy-button';
import { SubmitButton } from '@/components/submit-button';
import { PatientFields, PATIENT_FORM_ERRORS } from '@/components/clinical/patient-form';
import { PatientStatusBadge } from '@/components/clinical/patient-status';
import { updatePatient, setPatientStatus, purgePatient, invitePatientToPortal, setPortalAccess } from '@/clinical/patient-actions';
import { CLOSE_REASONS, ERROR_REASONS, REASON_LABEL } from '@/clinical/patients';
import { auditLabel } from '@/lib/audit-label';

export const metadata = { title: 'Edit patient' };

const SAVED: Record<string, string> = { portalOn: 'Portal access turned on.', portalOff: 'Portal access turned off. They are signed out and cannot sign in.' };

/** Everything about the record itself: details, portal access, status, and (admins, entered in error only) deletion. */
export default async function EditPatient({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string; invited?: string }> }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireAuth('NURSE')]);
  const p = await prisma.patient.findUnique({ where: { id }, include: { account: { select: { id: true, email: true, status: true, lastLoginAt: true, passwordHash: true } } } });
  if (!p) notFound();
  const [history, people] = await Promise.all([
    prisma.auditLog.findMany({ where: { target: `patient:${id}` }, orderBy: { at: 'desc' }, take: 12, include: { actor: { select: { name: true, email: true } } } }),
    prisma.user.findMany({ where: { id: { in: [p.registeredById, p.statusById].filter((x): x is string => !!x) } }, select: { id: true, name: true, email: true } }),
  ]);
  const who = (uid: string | null) => { const u = people.find((x) => x.id === uid); return u ? (u.name ?? u.email) : null; };
  let flash: { email: string; link: string; emailed: boolean } | null = null;
  if (sp.invited) {
    try { flash = JSON.parse((await cookies()).get('clinical_flash')?.value ?? 'null'); } catch { flash = null; }
  }
  const clinician = hasRole(user.role, 'CLINICIAN');
  const admin = hasRole(user.role, 'ADMIN');
  const eie = p.status === 'ENTERED_IN_ERROR';
  const hid = <input type="hidden" name="patientId" value={p.id} />;
  return (
    <>
      {sp.error && <Toast variant="error">{PATIENT_FORM_ERRORS[sp.error] ?? 'That did not work.'}</Toast>}
      {sp.saved && SAVED[sp.saved] && <Toast>{SAVED[sp.saved]}</Toast>}
      <PageHeader
        crumbs={[{ label: 'Patients', href: '/patients' }, { label: p.id, href: `/patients/${p.id}` }, { label: 'Edit' }]}
        title={`${p.givenName} ${p.familyName}`}
        subtitle={<span className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{p.id}</span><PatientStatusBadge status={p.status} />{p.origin === 'portal' ? <span className="text-xs">registered{who(p.registeredById) ? ` by ${who(p.registeredById)}` : ''} <Ago date={p.createdAt} /></span> : <span className="text-xs">from the synthetic cohort</span>}</span>}
      />

      <div className="max-w-3xl space-y-6">
        <SectionPanel icon={UserRound} title="Details" text={eie ? 'This record is marked entered in error and can no longer be edited.' : 'Who the patient is and who looks after them. Changes are audited field by field, and the rules re-run.'}>
          <form action={updatePatient}>
            {hid}
            <fieldset disabled={eie}>
              <PatientFields values={p} />
              <div className="mt-5 flex gap-2 border-t border-border pt-4">
                <SubmitButton className="btn btn-primary" pendingText="Saving…"><Save className="h-4 w-4" />Save details</SubmitButton>
                <Link href={`/patients/${p.id}`} className="btn btn-ghost">Cancel</Link>
              </div>
            </fieldset>
          </form>
        </SectionPanel>

        <SectionPanel icon={Smartphone} title="Patient portal" text="Their own timeline in plain language, questionnaires and a symptom diary. Never flags or risk scores.">
          {p.account ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm">
                <div className="font-medium">{p.account.email}</div>
                <div className="text-xs text-muted-foreground">{p.account.status === 'DISABLED' ? 'Access off' : !p.account.passwordHash ? 'Invited, not yet signed in' : p.account.lastLoginAt ? <>Last signed in <Ago date={p.account.lastLoginAt} /></> : 'Active'}</div>
              </div>
              <form action={setPortalAccess}>{hid}
                {p.account.status === 'DISABLED'
                  ? <button className="btn" name="on" value="1" disabled={p.status !== 'ACTIVE'}><Power className="h-4 w-4" />Turn access on</button>
                  : <button className="btn" name="on" value="0"><PowerOff className="h-4 w-4" />Turn access off</button>}
              </form>
              {admin && <Link href={`/admin/users/${p.account.id}`} className="text-xs text-primary hover:underline">Account in Admin</Link>}
            </div>
          ) : p.status !== 'ACTIVE' ? (
            <p className="text-sm text-muted-foreground">Only a record under monitoring can be invited.</p>
          ) : (
            <form action={invitePatientToPortal} className="space-y-2">{hid}
              <div className="flex flex-wrap gap-2"><input className="input max-w-sm" type="email" name="email" required placeholder="Their email address" aria-label="Email" /><button className="btn"><Mail className="h-4 w-4" />Invite</button></div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" name="sendEmail" value="1" defaultChecked />Email them the link (otherwise copy it below and share it securely)</label>
            </form>
          )}
          {flash && (
            <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><span><Copy className="mr-1 inline h-3.5 w-3.5" />Invite link{flash.emailed ? ', also emailed to them' : ''}. Shown once.</span><CopyButton text={flash.link} label="Copy link" /></div>
              <code className="mt-2 block break-all rounded bg-muted px-1.5 py-1 text-xs">{flash.link}</code>
            </div>
          )}
        </SectionPanel>

        <SectionPanel icon={Archive} title="Record status" text="A record is never deleted to correct it. Closing one stops monitoring: its flags close, future visits are cancelled and portal access stops. Everything stays readable.">
          {p.status !== 'ACTIVE' && (
            <div className="mb-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">
              <PatientStatusBadge status={p.status} /> {REASON_LABEL[p.statusReason ?? ''] ?? p.statusReason}{p.statusNote ? `: ${p.statusNote}` : ''}
              <span className="block text-xs text-muted-foreground">{who(p.statusById) ?? 'Someone'} · {p.statusAt && <Ago date={p.statusAt} />}</span>
            </div>
          )}
          {!clinician ? (
            <p className="text-sm text-muted-foreground">A rheumatologist closes, reopens or marks a record entered in error.</p>
          ) : p.status === 'ACTIVE' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <form action={setPatientStatus} className="space-y-2 rounded-lg border border-border p-3">{hid}
                <input type="hidden" name="status" value="INACTIVE" />
                <div className="font-medium">Close the record</div>
                <p className="text-xs text-muted-foreground">The patient left monitoring.</p>
                <select className="input" name="reason" required defaultValue=""><option value="" disabled>Reason…</option>{Object.entries(CLOSE_REASONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <input className="input" name="note" maxLength={500} placeholder="Note (required for Other)" />
                <SubmitButton className="btn" pendingText="Closing…"><Archive className="h-4 w-4" />Close record</SubmitButton>
              </form>
              <form action={setPatientStatus} className="space-y-2 rounded-lg border border-red-500/30 p-3">{hid}
                <input type="hidden" name="status" value="ENTERED_IN_ERROR" />
                <div className="font-medium">Mark entered in error</div>
                <p className="text-xs text-muted-foreground">This record should never have existed.</p>
                <select className="input" name="reason" required defaultValue=""><option value="" disabled>Reason…</option>{Object.entries(ERROR_REASONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <input className="input" name="note" maxLength={500} placeholder="Note, e.g. the record it duplicates" />
                <SubmitButton className="btn btn-danger" pendingText="Marking…"><OctagonX className="h-4 w-4" />Mark entered in error</SubmitButton>
              </form>
            </div>
          ) : (
            <form action={setPatientStatus}>{hid}
              <input type="hidden" name="status" value="ACTIVE" />
              <SubmitButton className="btn btn-primary" pendingText="Reopening…"><ArchiveRestore className="h-4 w-4" />Reopen the record</SubmitButton>
              <span className="ml-2 text-xs text-muted-foreground">Monitoring resumes: the rules re-run and portal access returns.</span>
            </form>
          )}
        </SectionPanel>

        {admin && eie && (
          <SectionPanel icon={Trash2} title="Delete permanently" text="Only a record marked entered in error can be deleted, with everything in it. This cannot be undone; the audit log keeps that it existed and why.">
            <form action={purgePatient} className="flex flex-wrap items-center gap-2">{hid}
              <input className="input max-w-56 font-mono" name="confirm" required pattern={p.id} placeholder={`Type ${p.id}`} aria-label={`Type ${p.id} to confirm`} autoComplete="off" />
              <SubmitButton className="btn btn-danger" pendingText="Deleting…"><Trash2 className="h-4 w-4" />Delete {p.id}</SubmitButton>
            </form>
          </SectionPanel>
        )}

        <SectionPanel icon={History} title="Record history" text="Changes to this record, newest first. Flag reviews are on each flag.">
          {history.length ? (
            <ul className="divide-y divide-border text-sm">
              {history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{auditLabel(h.action)} <span className="text-muted-foreground">· {h.actor?.name ?? h.actor?.email ?? 'system'}</span>{h.action === 'patient.update' && <ChangeList payload={h.payload} />}</span>
                  <span className="text-xs text-muted-foreground"><Ago date={h.at} /></span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">No changes recorded yet.</p>}
        </SectionPanel>
      </div>
    </>
  );
}

function ChangeList({ payload }: { payload: unknown }) {
  const changes = (payload as { changes?: Record<string, [string, string]> } | null)?.changes;
  if (!changes) return null;
  return <span className="mt-1 flex flex-wrap gap-1">{Object.entries(changes).map(([k, [a, b]]) => <Badge key={k} cls="bg-muted text-muted-foreground">{k}: {a || '—'} → {b || '—'}</Badge>)}</span>;
}
