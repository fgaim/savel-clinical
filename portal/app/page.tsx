import Link from 'next/link';
import { auth } from '@/lib/auth';
import { Wordmark } from '@/components/logo';

export const dynamic = 'force-dynamic';

/**
 * Deliberately minimal: a private workspace's front door. It says nothing about what the
 * team works on, so the address gives an outsider nothing to target.
 */
export default async function Home() {
  const session = await auth();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <h1><Wordmark mark className="text-6xl sm:text-7xl" /></h1>
      <p className="mt-4 text-sm text-muted-foreground">A community workspace. Access is by invitation.</p>
      <Link href={session?.user ? '/dashboard' : '/login'} className="btn btn-primary mt-8 h-11 px-6">{session?.user ? 'Open Workspace' : 'SIGN IN'}</Link>
    </main>
  );
}
