import Link from 'next/link';
import { AuthError } from 'next-auth';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ShieldCheck, ArrowLeft, KeyRound, ListChecks, Quote, Scale, Stethoscope, HeartPulse, UserCog, ClipboardCheck, ArrowRight } from 'lucide-react';
import { signIn, checkPassword } from '@/lib/auth';
import { issueTicket } from '@/lib/login-ticket';
import { config } from '@/lib/config';
import { prisma } from '@/lib/prisma';
import { currentUser, homeFor } from '@/lib/require-auth';
import { Logo, Wordmark } from '@/components/logo';
import { SubmitButton } from '@/components/submit-button';
import { CARE_TEAM } from '@/clinical/types';
import { demoPassword } from '@/clinical/data/cohort';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in' };
const TICKET = 'clinical_login_ticket';

async function passwordStep(formData: FormData) {
  'use server';
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');
  const ip = ((await headers()).get('x-forwarded-for')?.split(',')[0] ?? 'unknown').trim();
  const user = await checkPassword(email, password, ip);
  if (user === 'rate_limited') redirect('/login?error=rate');
  if (!user) redirect(`/login?error=invalid&email=${encodeURIComponent(email)}`);
  if (user.mfaEnabled) {
    // Only accounts with two-factor on see the code step.
    (await cookies()).set(TICKET, issueTicket(user.id), { httpOnly: true, sameSite: 'strict', maxAge: 300, path: '/login', secure: process.env.NODE_ENV === 'production' && (process.env.AUTH_URL ?? '').startsWith('https') });
    redirect('/login?step=code');
  }
  try {
    await signIn('credentials', { email, password, redirectTo: '/start' });
  } catch (e) {
    if (e instanceof AuthError) redirect('/login?error=invalid');
    throw e;
  }
}

async function codeStep(formData: FormData) {
  'use server';
  const jar = await cookies();
  const ticket = jar.get(TICKET)?.value;
  if (!ticket) redirect('/login?error=expired');
  try {
    await signIn('credentials', { ticket, code: String(formData.get('code') ?? '').replace(/\s+/g, ''), redirectTo: '/start' });
  } catch (e) {
    if (e instanceof AuthError) redirect('/login?step=code&error=code');
    throw e;
  }
}

/** One-click sign-in as a synthetic demo account (on only while CLINICAL_DEMO_PERSONAS is true). */
async function personaSignIn(formData: FormData) {
  'use server';
  if (!config.demoPersonas()) redirect('/login');
  const email = String(formData.get('email') ?? '');
  const allowed = [...CARE_TEAM.map((m) => m.email), 'patient@clinical.savel.ai'];
  if (!allowed.includes(email)) redirect('/login');
  try {
    await signIn('credentials', { email, password: demoPassword(), redirectTo: '/start' });
  } catch (e) {
    if (e instanceof AuthError) redirect('/login?error=persona');
    throw e;
  }
}

const ERRORS: Record<string, string> = {
  invalid: 'That email and password don’t match.',
  code: 'That code didn’t work. Use the current code from your authenticator app.',
  expired: 'The sign-in step expired. Enter your password again.',
  rate: 'Too many attempts. Wait a few minutes and try again.',
  SessionExpired: 'Your session ended. Sign in again.',
  CredentialsSignin: 'That email and password don’t match.',
  persona: 'That demo account is not available. Has the cohort been seeded?',
};

const PERSONAS = [
  { email: 'astrid.lindholm@clinical.savel.ai', icon: Stethoscope, who: 'Dr. Astrid Lindholm', what: 'Rheumatologist · today’s clinic, worklist, briefs' },
  { email: 'lena.berg@clinical.savel.ai', icon: ClipboardCheck, who: 'Lena Berg', what: 'Specialist nurse · safety labs and patient-reported data' },
  { email: 'helena.engstrom@clinical.savel.ai', icon: Scale, who: 'Dr. Helena Engström', what: 'Clinical lead · approves rule versions' },
  { email: 'jonas.ek@clinical.savel.ai', icon: UserCog, who: 'Jonas Ek', what: 'Admin · models, prompts, data, audit' },
  { email: 'patient@clinical.savel.ai', icon: HeartPulse, who: 'Patient', what: 'Patient portal · own timeline and questionnaires' },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; set?: string; step?: string; email?: string }> }) {
  const sp = await searchParams;
  const me = await currentUser();
  if (me && !sp.error) redirect(homeFor(me.role));
  const codeStepActive = sp.step === 'code' && !!(await cookies()).get(TICKET);
  const demo = config.demoPersonas();
  const patient = demo ? await prisma.user.findUnique({ where: { email: 'patient@clinical.savel.ai' }, select: { name: true } }) : null;
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="absolute inset-0 bg-gradient-to-br from-teal-950 via-slate-950 to-sky-950" aria-hidden />
        <div className="pointer-events-none absolute -top-32 -left-24 h-[28rem] w-[28rem] rounded-full bg-teal-500/25 blur-[110px]" aria-hidden />
        <div className="pointer-events-none absolute right-0 bottom-0 h-[24rem] w-[24rem] rounded-full bg-sky-500/20 blur-[110px]" aria-hidden />
        <div className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:22px_22px]" aria-hidden />
        <Link href="/" className="relative flex items-center gap-3 self-start text-white">
          <Logo size={34} />
          <span className="text-xl font-bold tracking-tight">Savel <span className="bg-gradient-to-r from-teal-300 to-sky-300 bg-clip-text text-transparent">Clinical</span></span>
        </Link>
        <div className="relative max-w-lg text-white">
          <h1 className="text-4xl leading-[1.15] font-semibold tracking-tight">Every patient’s story in one timeline. Every flag explains itself.</h1>
          <p className="mt-4 text-lg text-slate-300">Longitudinal care intelligence for rheumatoid arthritis: who needs attention first, and why.</p>
          <ul className="mt-8 space-y-4 text-sm text-slate-200">
            <li className="flex gap-3"><ListChecks className="mt-0.5 h-5 w-5 shrink-0 text-teal-300" /><span><span className="font-semibold text-white">Deterministic, versioned rules.</span> No LLM decides a flag; every one links to its data, rule version and guideline.</span></li>
            <li className="flex gap-3"><Quote className="mt-0.5 h-5 w-5 shrink-0 text-teal-300" /><span><span className="font-semibold text-white">Source-linked summaries.</span> Every sentence cites the data point it came from; unsupported claims are dropped.</span></li>
            <li className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-teal-300" /><span><span className="font-semibold text-white">Human in the loop.</span> Clinicians review, comment and approve; every action is in the audit trail.</span></li>
          </ul>
        </div>
        <p className="relative text-xs text-slate-400">Research prototype on synthetic patients · EU-hosted · sign-ins are logged</p>
      </section>

      <section className="flex items-center justify-center bg-page-surface px-4 py-12">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-8 flex items-center gap-2 lg:hidden"><Logo size={30} /><Wordmark className="text-2xl" /></Link>
          <div className="panel p-6 sm:p-8">
            {codeStepActive ? (
              <form action={codeStep} className="space-y-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="h-5 w-5" /></span>
                  <div>
                    <h2 className="text-2xl font-semibold leading-tight tracking-tight">Two-factor check</h2>
                    <p className="text-sm text-muted-foreground">Enter the 6-digit code from your authenticator app.</p>
                  </div>
                </div>
                {sp.error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{ERRORS[sp.error] ?? 'Sign-in failed.'}</p>}
                <input className="input h-12 text-center text-2xl tracking-[0.5em] tabular-nums" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus placeholder="••••••" aria-label="Authenticator code" />
                <button className="btn btn-primary h-11 w-full" type="submit">Verify and sign in</button>
                <Link href="/login" className="flex items-center justify-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Use a different account</Link>
              </form>
            ) : (
              <form action={passwordStep} className="space-y-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><KeyRound className="h-5 w-5" /></span>
                  <div>
                    <h2 className="text-2xl font-semibold leading-tight tracking-tight">Sign in</h2>
                    <p className="text-sm text-muted-foreground">Clinic staff and patients.</p>
                  </div>
                </div>
                {sp.set && <p className="rounded-lg bg-primary/10 px-3 py-2 text-sm">Password set. Sign in to continue.</p>}
                {sp.error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{ERRORS[sp.error] ?? 'Sign-in failed.'}</p>}
                <input className="input h-11" type="email" name="email" required autoComplete="email" placeholder="Email" aria-label="Email" defaultValue={sp.email} autoFocus={!sp.email && !demo} />
                <input className="input h-11" type="password" name="password" required autoComplete="current-password" placeholder="Password" aria-label="Password" autoFocus={!!sp.email} />
                <button className="btn btn-primary h-11 w-full" type="submit">Continue</button>
              </form>
            )}
          </div>
          {demo && !codeStepActive && (
            <div className="mt-6">
              <div className="mb-2 flex items-center gap-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase"><span className="h-px flex-1 bg-border" />Explore as a demo persona<span className="h-px flex-1 bg-border" /></div>
              <div className="grid gap-2">
                {PERSONAS.map((p) => (
                  <form key={p.email} action={personaSignIn}>
                    <input type="hidden" name="email" value={p.email} />
                    <SubmitButton className="group flex w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-left transition-all hover:border-primary/40 hover:shadow-sm" pendingText="Signing in…">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-500/15 to-sky-500/15 text-primary"><p.icon className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{p.email.startsWith('patient') && patient?.name ? `${patient.name} (patient)` : p.who}</span><span className="block truncate text-xs text-muted-foreground">{p.what}</span></span>
                      <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </SubmitButton>
                  </form>
                ))}
              </div>
              <p className="mt-3 text-center text-xs text-muted-foreground">Synthetic accounts and synthetic patients. Not for clinical use.</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
