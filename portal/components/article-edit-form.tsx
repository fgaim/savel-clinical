import Link from 'next/link';
import { saveArticle } from '@/app/actions';
import { MarkdownEditor } from '@/components/markdown-editor';
import type { Article } from '@/generated/prisma/client';

/** Edit an article's details and text (editors). Saving clears an earlier approval. */
export function ArticleEditForm({ a, note }: { a: Article; note: string }) {
  const field = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm';
  return (
    <form action={saveArticle} className="space-y-3">
      <input type="hidden" name="id" value={a.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium sm:col-span-2">Title<input name="title" defaultValue={a.title} required className={field} /></label>
        <label className="block text-xs font-medium sm:col-span-2">Summary<textarea name="dek" defaultValue={a.dek ?? ''} rows={2} className={field} placeholder="One sentence for lists and previews" /></label>
        <label className="block text-xs font-medium">Authors<input name="authors" defaultValue={a.authors.join(', ')} className={field} placeholder="Erena.fyi Editorial" /></label>
        <label className="block text-xs font-medium">Date<input type="date" name="date" defaultValue={a.date.toISOString().slice(0, 10)} required className={field} /></label>
        <label className="block text-xs font-medium">Topics<input name="topics" defaultValue={a.topics.join(', ')} className={field} placeholder="sovereignty-red-sea, history" /></label>
        <label className="block text-xs font-medium">Related posts (erena item ids)<input name="items" defaultValue={a.itemIds.join(', ')} className={field} placeholder="KFXHXQ" /></label>
        <label className="block text-xs font-medium">Featured figure caption<input name="imageCaption" defaultValue={a.imageCaption ?? ''} className={field} placeholder="What the image shows" /></label>
        <label className="block text-xs font-medium">Featured figure credit<input name="imageCredit" defaultValue={a.imageCredit ?? ''} className={field} placeholder="Source or photographer" /></label>
        <label className="block text-xs font-medium sm:col-span-2">Also published at<input name="canonicalUrl" type="url" defaultValue={a.canonicalUrl ?? ''} className={field} placeholder="https://…" /></label>
      </div>
      <MarkdownEditor
        name="markdown"
        initial={a.markdown}
        document
        label="Article text"
        minHeight="min-h-[60vh]"
        actions={<><Link href={`/articles/${a.id}`} className="btn btn-ghost h-7 text-xs">Cancel</Link><button className="btn btn-primary h-7 text-xs">Save</button></>}
      />
      <p className="muted text-xs">{note}</p>
    </form>
  );
}
