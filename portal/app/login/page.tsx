import { redirect } from 'next/navigation';
import { Activity } from 'lucide-react';
import { auth, signIn } from '@/lib/auth';
import { AuthError } from 'next-auth';
import { PrototypeBanner } from '@/components/prototype-banner';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await auth();
  if (session?.user) redirect('/worklist');
  const params = await searchParams;

  async function handleLogin(formData: FormData) {
    'use server';
    const email = String(formData.get('email') ?? '');
    const password = String(formData.get('password') ?? '');
    try {
      await signIn('credentials', { email, password, redirectTo: '/worklist' });
    } catch (e) {
      if (e instanceof AuthError) {
        redirect('/login?error=InvalidCredentials');
      }
      throw e;
    }
  }

  return (
    <div className="min-h-screen bg-page-surface">
      <PrototypeBanner />
      <main className="flex min-h-[calc(100vh-2.25rem)] items-center justify-center p-4">
      <div className="panel w-full max-w-sm p-6">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Activity className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold">Savel Clinical</h1>
            <p className="text-xs text-muted-foreground">Longitudinal RA Monitoring Prototype</p>
          </div>
        </div>

        {params.error && (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {params.error === 'SessionExpired' ? 'Your session expired. Please sign in again.' : 'Invalid email or password.'}
          </div>
        )}

        <form action={handleLogin} className="space-y-4">
          <div>
            <label htmlFor="email" className="label mb-1 block">Email</label>
            <input id="email" name="email" type="email" required autoComplete="email" className="input" placeholder="clinician@clinical.savel.ai" />
          </div>
          <div>
            <label htmlFor="password" className="label mb-1 block">Password</label>
            <input id="password" name="password" type="password" required autoComplete="current-password" className="input" />
          </div>
          <button type="submit" className="btn btn-primary w-full">Sign in</button>
        </form>
      </div>
    </main>
    </div>
  );
}
