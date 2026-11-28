import Link from 'next/link';
import { saveBrief } from '@/app/actions';
import { MarkdownEditor } from '@/components/markdown-editor';

/** Edit a brief in the rich editor (tables kept), with Save and Cancel in its toolbar. Editors only. */
export function BriefEditForm({ id, markdown, note }: { id: string; markdown: string; note: string }) {
  return (
    <form action={saveBrief} className="mt-3 space-y-2">
      <input type="hidden" name="id" value={id} />
      <MarkdownEditor
        name="markdown"
        initial={markdown}
        document
        label="Brief text"
        minHeight="min-h-[60vh]"
        actions={<><Link href={`/briefs/${id}`} className="btn btn-ghost h-7 text-xs">Cancel</Link><button className="btn btn-primary h-7 text-xs">Save</button></>}
      />
      <p className="muted text-xs">{note}</p>
    </form>
  );
}
