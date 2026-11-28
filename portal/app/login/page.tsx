import Link from 'next/link';
import { AuthError } from 'next-auth';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ShieldCheck, ArrowLeft, KeyRound } from 'lucide-react';
import { signIn, checkPassword } from '@/lib/auth';
import { issueTicket } from '@/lib/login-ticket';
import { Wordmark } from '@/components/logo';

export const dynamic = 'force-dynamic';
const TICKET = 'erena_login_ticket';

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
    await signIn('credentials', { email, password, redirectTo: '/dashboard' });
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
    await signIn('credentials', { ticket, code: String(formData.get('code') ?? '').replace(/\s+/g, ''), redirectTo: '/dashboard' });
  } catch (e) {
    if (e instanceof AuthError) redirect('/login?step=code&error=code');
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
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; set?: string; step?: string; email?: string }> }) {
  const sp = await searchParams;
  const codeStepActive = sp.step === 'code' && !!(await cookies()).get(TICKET);
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-card lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="absolute inset-0 opacity-[0.07]" style={{ background: 'linear-gradient(135deg, var(--flag-green) 0%, var(--flag-green) 33%, var(--flag-red) 33%, var(--flag-red) 66%, var(--flag-blue) 66%)' }} aria-hidden />
        <Link href="/" className="relative self-start"><Wordmark mark className="text-4xl" /></Link>
        <div className="relative max-w-md">
          <h1 className="text-3xl leading-tight font-semibold tracking-tight">Community workspace</h1>
          <p className="mt-4 text-muted-foreground">Access is by invitation only.</p>
        </div>
        <p className="relative text-xs text-muted-foreground">Sign-ins are logged.</p>
      </section>

      <section className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-8 inline-block lg:hidden"><Wordmark mark className="text-3xl" /></Link>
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
            <form action={passwordStep} className="space-y-5">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><KeyRound className="h-5 w-5" /></span>
                <div>
                  <h2 className="text-2xl font-semibold leading-tight tracking-tight">Sign in</h2>
                  <p className="text-sm text-muted-foreground">Welcome back.</p>
                </div>
              </div>
              {sp.set && <p className="rounded-lg bg-primary/10 px-3 py-2 text-sm">Password set. Sign in to continue.</p>}
              {sp.error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{ERRORS[sp.error] ?? 'Sign-in failed.'}</p>}
              <input className="input h-11" type="email" name="email" required autoComplete="email" placeholder="Email" aria-label="Email" defaultValue={sp.email} autoFocus={!sp.email} />
              <input className="input h-11" type="password" name="password" required autoComplete="current-password" placeholder="Password" aria-label="Password" autoFocus={!!sp.email} />
              <button className="btn btn-primary h-11 w-full" type="submit">Continue</button>
              <p className="text-center text-xs text-muted-foreground lg:hidden">Access is by invitation.</p>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
