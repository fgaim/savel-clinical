import { notFound } from 'next/navigation';
import { guideDoc } from '@/lib/guide';
import { Markdown, outline } from '@/components/markdown';

// Rendered per request: docs/ is copied into the runtime image, not the build stage.
export const dynamic = 'force-dynamic';

export default async function GuidePage({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  const d = guideDoc(doc);
  if (!d) notFound();
  const toc = outline(d.markdown);
  const unverified = (d.markdown.match(/⟦verify/g) ?? []).length;
  return (
    <div className="flex gap-6">
      <article className="panel min-w-0 flex-1 p-6 md:p-8">
        {unverified > 0 && (
          <p className="mb-4 rounded-lg bg-amber-500/10 px-3 py-2 text-sm">Draft: {unverified} statement{unverified === 1 ? '' : 's'} still marked ⟦verify⟧ need sources before this text is published.</p>
        )}
        <Markdown anchors>{d.markdown}</Markdown>
      </article>
      {toc.length > 4 && (
        <nav aria-label="On this page" className="hidden w-60 shrink-0 xl:block">
          <div className="sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto">
            <div className="label mb-2 px-2">On this page</div>
            <ul className="space-y-0.5 text-sm">
              {toc.map((h) => (
                <li key={h.id}><a href={`#${h.id}`} className={`block rounded-md px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground ${h.depth === 3 ? 'pl-5 text-xs' : ''}`}>{h.text}</a></li>
              ))}
            </ul>
          </div>
        </nav>
      )}
    </div>
  );
}
