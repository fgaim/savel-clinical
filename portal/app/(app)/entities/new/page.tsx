import { UserPlus } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader } from '@/components/ui';
import { NewActorForm } from '@/components/new-actor-form';

/** Add a known actor by hand (editors and admins). */
export default async function NewActor() {
  await requireAuth('EDITOR');
  return (
    <>
      <PageHeader title="Add an actor" icon={UserPlus} crumbs={[{ label: 'Actors', href: '/entities' }, { label: 'Add an actor' }]}
        subtitle="Someone known to post about Eritrea. Only what they publicly state about themselves: never a guess about who runs an account, and no private details." />
      <section className="panel max-w-2xl p-5"><NewActorForm /></section>
    </>
  );
}
