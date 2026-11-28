import { notFound } from 'next/navigation';
import { readDoc } from '@/lib/docs';
import { requirePublicSite } from '@/lib/public-site';
import { Markdown } from '@/components/markdown';

export default async function About() {
  await requirePublicSite();
  const md = readDoc('WHY-ERENA-FYI.md');
  if (!md) notFound();
  const unverified = (md.match(/⟦verify/g) ?? []).length;
  return (
    <>
      {unverified > 0 && (
        <div className="mb-6 rounded-md bg-amber-500/10 p-3 text-sm">
          Draft: {unverified} statement{unverified === 1 ? '' : 's'} still marked ⟦verify⟧ need sources before this page goes live.
        </div>
      )}
      <Markdown>{md}</Markdown>
    </>
  );
}
