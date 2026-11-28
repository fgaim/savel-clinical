import { findValidToken } from '@/lib/auth-tokens';
import { setPasswordWithToken } from '@/app/actions';

export const dynamic = 'force-dynamic';

export default async function SetPassword({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const sp = await searchParams;
  const row = sp.token ? await findValidToken(sp.token) : null;
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="panel w-full max-w-sm space-y-4 p-6">
        <h1 className="text-xl font-semibold">Set your password</h1>
        {!row ? (
          <p className="text-sm text-red-600">This link is invalid, used or expired. Ask an administrator for a new one.</p>
        ) : (
          <form action={setPasswordWithToken} className="space-y-3">
            <p className="muted text-sm">For {row.user.email}. Use at least 12 characters; a passphrase is best.</p>
            {sp.error === 'short' && <p className="text-sm text-red-600">Use at least 12 characters.</p>}
            <input type="hidden" name="token" value={sp.token} />
            <input className="input" type="password" name="password" minLength={12} required autoComplete="new-password" placeholder="New password" />
            <button className="btn btn-primary w-full justify-center">Set password</button>
          </form>
        )}
      </div>
    </main>
  );
}
