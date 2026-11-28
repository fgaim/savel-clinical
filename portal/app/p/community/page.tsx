import { cookies } from 'next/headers';
import { getSetting } from '@/lib/settings';
import { notFound } from 'next/navigation';
import { requirePublicSite } from '@/lib/public-site';
import { joinCommunity } from '@/app/actions';

const ERR: Record<string, string> = { consent: 'Please confirm your consent to be listed.', form: 'Please fill in your name, field and a valid email.', rate: 'Too many submissions from this network; try again later.' };

export default async function Community({ searchParams }: { searchParams: Promise<{ joined?: string; error?: string }> }) {
  await requirePublicSite();
  if (!(await getSetting<boolean>('community.enabled'))) notFound(); // optional feature, off by default
  const sp = await searchParams;
  const removeUrl = sp.joined ? (await cookies()).get('erena_remove_link')?.value : undefined;
  return (
    <>
      <h1 className="text-2xl font-semibold">Eritrean professionals directory</h1>
      <p className="muted mt-2 max-w-2xl text-sm">An opt-in directory that helps Eritrean professionals in the diaspora find and support each other. You choose what to share. It is separate from everything else on erena.fyi: it never uses monitoring data, and monitoring never uses it. You can remove yourself at any time, which deletes your entry completely.</p>
      {sp.joined ? (
        <div className="panel mt-6 p-5 text-sm">
          <p className="font-medium">Thank you. Your entry will appear after a quick review.</p>
          {removeUrl && <p className="mt-2">Keep this private link to remove yourself at any time (also emailed to you if email is set up):<code className="mt-1 block break-all">{removeUrl}</code></p>}
        </div>
      ) : (
        <form action={joinCommunity} className="panel mt-6 max-w-xl space-y-3 p-5">
          {sp.error && <p className="text-sm text-red-600">{ERR[sp.error] ?? 'Something went wrong.'}</p>}
          <input className="input" name="displayName" required placeholder="Name as you want it shown" />
          <input className="input" name="field" required placeholder="Field, e.g. Software engineering, Medicine, Law" />
          <input className="input" name="location" placeholder="Location (optional; as broad as you like, e.g. “Europe”)" />
          <input className="input" name="link" type="url" placeholder="Public profile link (optional)" />
          <textarea className="input" name="bio" rows={3} placeholder="A sentence or two about your work (optional)" />
          <input className="input" name="contactEmail" type="email" required placeholder="Email (private; used for your removal link)" />
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="contactVisible" value="yes" className="mt-1" /> Show my email to signed-in erena team members so they can connect me with others.</label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="consent" value="yes" required className="mt-1" /> I consent to being listed with the details above, and I understand I can remove myself at any time.</label>
          <button className="btn btn-primary">Join the directory</button>
        </form>
      )}
    </>
  );
}
