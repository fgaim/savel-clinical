import { removeCommunityMember } from '@/app/actions';

export default async function Remove({ searchParams }: { searchParams: Promise<{ token?: string; done?: string }> }) {
  const sp = await searchParams;
  if (sp.done) return <p className="panel p-5">{sp.done === '1' ? 'Your entry has been deleted.' : 'That link is invalid or the entry was already removed.'}</p>;
  return (
    <form action={removeCommunityMember} className="panel max-w-md space-y-3 p-5">
      <h1 className="text-xl font-semibold">Remove my directory entry</h1>
      <p className="muted text-sm">This permanently deletes your entry.</p>
      <input type="hidden" name="token" value={sp.token ?? ''} />
      <button className="btn btn-danger">Delete my entry</button>
    </form>
  );
}
