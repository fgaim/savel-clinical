import { redirect } from 'next/navigation';
import { VenetianMask, ArrowRight, Undo2, Lock, ShieldCheck } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { requireAuth, demoShell, homeFor } from '@/lib/require-auth';
import { canDemoAs, isDemoPersona, DEMO_TTL_MS } from '@/lib/demo';
import { roleLabel } from '@/lib/roles';
import { switchPersona, returnFromPersona } from '@/app/actions';
import { PageHeader, Empty } from '@/components/ui';
import { Avatar } from '@/components/avatar';
import { SubmitButton } from '@/components/submit-button';
import { PERSONA_STORY, PATIENT_STORY } from '@/clinical/demo-personas';
import type { Role } from '@/generated/prisma/client';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Demo personas' };

const ORDER: Role[] = ['CLINICIAN', 'CLINICAL_LEAD', 'NURSE', 'ADMIN', 'PATIENT'];

/** Signed-in staff can act as a synthetic persona for a while, to show the product from each role's side. */
export default async function DemoPersonas() {
  const [user, demo] = await Promise.all([requireAuth('ANY'), demoShell()]);
  if (!demo.available) redirect(`${homeFor(user.role)}?error=forbidden`);
  const realRole = demo.realRole ?? user.role;
  const accounts = (await prisma.user.findMany({ where: { status: 'ACTIVE', email: { endsWith: `@${config.demoDomain()}` } }, select: { id: true, name: true, email: true, title: true, role: true, image: true } }))
    .filter((u) => isDemoPersona(u.email))
    .sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role) || a.email.localeCompare(b.email));
  const staff = accounts.filter((a) => a.role !== 'PATIENT');
  const patients = accounts.filter((a) => a.role === 'PATIENT');
  const hours = DEMO_TTL_MS / 3_600_000;

  const Card = ({ a }: { a: (typeof accounts)[number] }) => {
    const current = a.id === user.id;
    const allowed = canDemoAs(realRole, a.role);
    return (
      <li className={`flex items-center gap-3 rounded-xl border bg-card px-4 py-3 ${current ? 'border-primary/50 ring-1 ring-primary/20' : 'border-border'}`}>
        <Avatar user={a} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 text-sm font-medium">{a.name ?? a.email}<span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{roleLabel(a.role)}</span>{current && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">Viewing now</span>}</div>
          <p className="mt-0.5 text-xs text-muted-foreground">{a.title ? `${a.title} · ` : ''}{a.role === 'PATIENT' ? PATIENT_STORY : PERSONA_STORY[a.email] ?? ''}</p>
        </div>
        {current ? null : allowed ? (
          <form action={switchPersona}>
            <input type="hidden" name="userId" value={a.id} />
            <SubmitButton className="btn shrink-0" pendingText="Switching…">View as<ArrowRight className="h-4 w-4" /></SubmitButton>
          </form>
        ) : (
          <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground" title="Above your own role"><Lock className="h-3.5 w-3.5" />Above your role</span>
        )}
      </li>
    );
  };

  return (
    <>
      <PageHeader title="Demo personas" icon={VenetianMask} subtitle={`Show Savel Clinical from each role’s side. You act as a synthetic account for up to ${hours} hours, then return to yourself automatically. Switches are recorded in the audit log under your own account.`}>
        {demo.acting && (
          <form action={returnFromPersona}><SubmitButton className="btn btn-primary" pendingText="Returning…"><Undo2 className="h-4 w-4" />Return to {demo.acting.realName}</SubmitButton></form>
        )}
      </PageHeader>
      {accounts.length ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-6">
            <section>
              <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Clinic team</h2>
              <ul className="space-y-2">{staff.map((a) => <Card key={a.id} a={a} />)}</ul>
            </section>
            {patients.length > 0 && (
              <section>
                <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Patients</h2>
                <ul className="space-y-2">{patients.map((a) => <Card key={a.id} a={a} />)}</ul>
              </section>
            )}
          </div>
          <aside className="panel h-fit space-y-3 p-4 text-sm">
            <div className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4 text-primary" />How it works</div>
            <ul className="list-disc space-y-1.5 pl-4 text-muted-foreground">
              <li>Only signed-in staff see this page; the sign-in page lists no accounts.</li>
              <li>Persona accounts have no password and can only be reached from here.</li>
              <li>You can view as roles up to your own; the patient persona is open to all staff.</li>
              <li>Actions you take while viewing as a persona are made as that persona.</li>
            </ul>
          </aside>
        </div>
      ) : (
        <Empty icon={VenetianMask}>No demo personas yet. An admin can create them under Admin → Synthetic data.</Empty>
      )}
    </>
  );
}
