import { redirect } from 'next/navigation';
import { currentUser, homeFor } from '@/lib/require-auth';

export const dynamic = 'force-dynamic';

/** Where sign-in lands: each role's home (patients in their portal, staff on Today). */
export default async function Start() {
  const user = await currentUser();
  redirect(user ? homeFor(user.role) : '/login');
}
