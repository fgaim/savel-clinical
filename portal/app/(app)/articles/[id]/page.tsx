import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CheckCircle2, FileDown, GitCompare, Globe, ImagePlus, Link2, Pencil } from 'lucide-react';
import { approveArticle, checkArticleLinks, correctArticle, deleteArticleFigure, publishArticle, retryPublishedAudio, setArticleFeatured, takeArticleRepoCopy, uploadArticleFigure } from '@/app/actions';
import { placedFigures, withFigureUrls } from '@/lib/article-figures';
import { differsFromPublished, publicArticlePath, type Correction } from '@/lib/article-publish';
import { CopyButton } from '@/components/copy-button';
import { getSetting } from '@/lib/settings';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { byline, repoCopy, type LinkReport } from '@/lib/articles';
import { ARTICLE_DATE } from '@/lib/article-report';
import { articleSpeech, speechHash } from '@/lib/speech';
import { Breadcrumbs } from '@/components/ui';
import { Toast } from '@/components/toast';
import { Markdown } from '@/components/markdown';
import { SubmitButton } from '@/components/submit-button';
import { SplitButton } from '@/components/split-button';
import { ListenButton } from '@/components/listen-button';
import { ArticleEditForm } from '@/components/article-edit-form';
import { Ago } from '@/components/when';
import { Logo, Wordmark } from '@/components/logo';

const who = (u: { name: string | null; email: string } | null) => u?.name || u?.email || 'someone';

/** One article, laid out like its PDF (E209), with its actions beside it. */
export default async function ArticlePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; error?: string; saved?: string; approved?: string; published?: string; figure?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requireAuth(), params, searchParams]);
  const a = await prisma.article.findUnique({ where: { id }, include: { editedBy: { select: { name: true, email: true } }, approvedBy: { select: { name: true, email: true } } } });
  if (!a) notFound();
  const editor = hasRole(user.role, 'EDITOR');
  const editing = !!sp.edit && editor;
  const by = byline(a.authors);
  const date = ARTICLE_DATE.format(a.date);
  const [twoPerson, publicSite, figures, items] = await Promise.all([
    getSetting<boolean>('publish.twoPersonRule'),
    getSetting<boolean>('public.siteEnabled'),
    prisma.articleFigure.findMany({ where: { articleId: id }, orderBy: { createdAt: 'asc' }, select: { name: true, width: true, height: true, bytes: true, hash: true, source: true } }),
    a.itemIds.length ? prisma.item.findMany({ where: { id: { in: a.itemIds } }, select: { id: true, title: true, oneLiner: true, authorName: true, platform: true } }) : [],
  ]);
  // The repository file changed after the article was edited here: an editor may take it deliberately.
  const repo = editor && a.editedAt ? repoCopy(a) : null;
  const audioHash = speechHash(articleSpeech(a.title, by, a.markdown));
  const audioReady = a.audioStatus === 'READY' && a.audioHash === audioHash;
  const links = a.linkReport as LinkReport | null;
  const failed = links?.results.filter((r) => r.ok === false) ?? [];
  const byHand = links?.results.filter((r) => r.ok === null) ?? [];
  const cannotApprove = twoPerson && a.editedById === user.id;
  // Figures are addressed by name; ?v= names the version, so a replaced image is never served stale.
  const version = new Map(figures.map((f) => [f.name, f.hash]));
  const figureUrl = (name: string) => `/api/articles/${a.id}/figures/${encodeURIComponent(name)}?v=${version.get(name) ?? ''}`;
  const body = withFigureUrls(a.markdown, `/api/articles/${a.id}/figures`, (n) => version.get(n));
  const placed = new Set(placedFigures(a.markdown));
  const missing = [...placed, ...(a.imageName ? [a.imageName] : [])].filter((n) => !version.has(n));
  const corrections = (a.corrections ?? []) as Correction[];
  const updatePending = !!a.publishedAt && differsFromPublished(a);
  const cannotPublish = twoPerson && a.approvedById === user.id;
  return (
    <>
      <Breadcrumbs crumbs={[{ label: 'Articles', href: '/articles' }, { label: a.title }]} />
      {sp.saved && <Toast>Saved.{a.status === 'DRAFT' ? ' An editor approves it before it is shared.' : ''}</Toast>}
      {sp.approved && <Toast>Approved. The PDF no longer carries the draft mark.</Toast>}
      {sp.published && <Toast>Published on the public site.</Toast>}
      {sp.figure && <Toast>Figure added. Place it in the text with ![Caption](figures/{sp.figure}).</Toast>}
      {sp.error === 'twoPerson' && <Toast variant="error">You edited this article last, so another editor approves it (two-person rule).</Toast>}
      {sp.error && sp.error !== 'twoPerson' && <Toast variant="error">{sp.error}</Toast>}
      <div className="max-w-6xl lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-6">
        <aside aria-label="Article actions" className="mb-4 space-y-3 lg:sticky lg:top-6 lg:mb-0">
          <div className="panel flex flex-wrap gap-2 p-3 lg:flex-col">
            <ListenButton audio={`/api/articles/${a.id}/audio`} hash={audioHash} title={a.title} subtitle="Open the article" href={`/articles/${a.id}`} ready={audioReady} seconds={audioReady ? a.audioSeconds : null} className="btn btn-primary lg:w-full" />
            <div className="lg:w-full">
              <SplitButton
                fill
                href={`/api/articles/${a.id}/pdf`}
                download
                label={<><FileDown className="h-4 w-4" />Download PDF</>}
                menuLabel="Other formats"
                options={editor ? [{ label: 'Markdown (.md)', href: `/api/articles/${a.id}/md`, download: true, title: 'With its front matter, ready for the articles/ folder' }, { label: 'HTML (.html)', href: `/api/articles/${a.id}/html`, download: true, title: 'A self-contained web page' }] : []}
              />
            </div>
            {editor && !editing && <Link href={`/articles/${a.id}?edit=1`} className="btn lg:w-full"><Pencil className="h-4 w-4" />Edit</Link>}
            {editor && (
              <form action={checkArticleLinks} className="lg:w-full">
                <input type="hidden" name="id" value={a.id} />
                <SubmitButton className="btn w-full" title="Open every cited link and report the ones that fail" pendingText="Checking links…"><Link2 className="h-4 w-4" />Check links</SubmitButton>
              </form>
            )}
          </div>
          <section className="panel p-3 text-sm">
            <h2 className="flex items-center gap-2 font-medium"><CheckCircle2 className="h-4 w-4 text-primary" />Status</h2>
            <p className="muted mt-1 text-xs">
              {a.status === 'APPROVED' && a.approvedAt ? <>Approved <Ago date={a.approvedAt} /> by {who(a.approvedBy)}.</> : 'Draft: an editor approves it before it is shared. Until then the PDF is marked as a draft.'}
              {a.editedAt ? <> Edited <Ago date={a.editedAt} /> by {who(a.editedBy)}.</> : a.sourcePath ? <> As written in the repository (articles/{a.sourcePath}).</> : null}
            </p>
            {editor && a.status === 'DRAFT' && (
              <form action={approveArticle} className="mt-2">
                <input type="hidden" name="id" value={a.id} />
                <button className="btn btn-primary w-full" disabled={cannotApprove} title={cannotApprove ? 'You edited it last: another editor approves' : undefined}>Approve</button>
              </form>
            )}
          </section>
          {repo?.changed && (
            <section className="panel border-amber-500/40 p-3 text-sm">
              <h2 className="flex items-center gap-2 font-medium"><GitCompare className="h-4 w-4 text-amber-600" />Repository copy differs</h2>
              <p className="muted mt-1 text-xs">The file in the repository changed after this article was edited here. The text here stays as it is unless you take the repository version, which replaces it and clears the approval.</p>
              <form action={takeArticleRepoCopy} className="mt-2">
                <input type="hidden" name="id" value={a.id} />
                <SubmitButton className="btn w-full" pendingText="Replacing…">Take repository version</SubmitButton>
              </form>
            </section>
          )}
          {editor && publicSite && (
            <section className="panel p-3 text-sm">
              <h2 className="flex items-center gap-2 font-medium"><Globe className="h-4 w-4 text-primary" />Public site</h2>
              {a.publishedAt ? (
                <p className="muted mt-1 text-xs">
                  {a.retractedAt ? <>Retracted <Ago date={a.retractedAt} />. The page stays with a notice. </> : <>Published <Ago date={a.publishedAt} />{a.publishedUpdatedAt ? <>, updated <Ago date={a.publishedUpdatedAt} /></> : null}. </>}
                  <a className="underline" href={publicArticlePath(a.slug)} target="_blank" rel="noopener noreferrer">Open the public page</a>.
                  {updatePending && (a.status === 'APPROVED' ? ' This approved version differs from the published one.' : ' Changed since publication: approve it to publish the update.')}
                </p>
              ) : <p className="muted mt-1 text-xs">Not published. {a.status === 'APPROVED' ? (twoPerson ? 'Another editor than the approver publishes it.' : '') : 'Approve it first.'}</p>}
              {a.status === 'APPROVED' && (!a.publishedAt || updatePending) && !a.retractedAt && (
                <form action={publishArticle} className="mt-2 space-y-2">
                  <input type="hidden" name="id" value={a.id} />
                  {a.publishedAt && <textarea name="note" required rows={2} className="w-full rounded-lg border border-border bg-background px-2 py-1 text-xs" placeholder="What changed (shown with the article)" />}
                  <SubmitButton className="btn btn-primary w-full" disabled={cannotPublish} title={cannotPublish ? 'You approved it: another editor publishes' : undefined} pendingText="Publishing…">{a.publishedAt ? 'Publish update' : 'Publish'}</SubmitButton>
                </form>
              )}
              {a.publishedAt && !a.retractedAt && (
                <details className="mt-2 text-xs">
                  <summary className="cursor-pointer text-muted-foreground">Correction or retraction</summary>
                  <form action={correctArticle} className="mt-2 space-y-2">
                    <input type="hidden" name="id" value={a.id} />
                    <textarea name="note" required rows={2} className="w-full rounded-lg border border-border bg-background px-2 py-1 text-xs" placeholder="The correction, as readers will see it" />
                    <label className="flex items-center gap-2"><input type="checkbox" name="retract" value="1" />Retract the article</label>
                    <SubmitButton className="btn w-full" pendingText="Saving…">Log it publicly</SubmitButton>
                  </form>
                </details>
              )}
              {a.publishedAt && !a.retractedAt && (
                <div className="mt-2 border-t border-border pt-2 text-xs">
                  <span className="font-medium">Public Listen: </span>
                  <span className="muted">
                    {a.publishedAudioStatus === 'READY' ? `ready${a.publishedAudioSeconds ? `, ${Math.max(1, Math.round(a.publishedAudioSeconds / 60))} min` : ''}.`
                      : a.publishedAudioStatus === 'GENERATING' ? 'recording the published version; it appears on the public page when done.'
                      : a.publishedAudioStatus === 'FAILED' ? 'the recording failed.'
                      : a.lang.startsWith('en') ? 'no recording.' : 'not available: narration is in English only.'}
                  </span>
                  {(a.publishedAudioStatus === 'FAILED' || (!a.publishedAudioStatus && a.lang.startsWith('en'))) && (
                    <form action={retryPublishedAudio} className="mt-1.5"><input type="hidden" name="id" value={a.id} /><SubmitButton className="btn h-7 w-full text-xs" pendingText="Queuing…">Record it</SubmitButton></form>
                  )}
                </div>
              )}
              {corrections.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-border pt-2 text-xs">
                  {corrections.map((c, i) => <li key={i}><span className="muted">{c.at.slice(0, 10)}:</span> {c.note}</li>)}
                </ul>
              )}
            </section>
          )}
        </aside>
        <div className="min-w-0 space-y-4">
          {editing && (
            <section className="panel p-4 text-sm">
              <ArticleEditForm a={a} note={`Every source stays a link in the text.${twoPerson ? ' After you save, another editor approves it.' : ' Saving clears an earlier approval.'}`} />
            </section>
          )}
          <article className="overflow-hidden rounded-xl border border-border bg-card shadow-sm" lang={a.lang}>
            <header className="bg-[#0b1f3a] px-5 pt-6 pb-5 text-white sm:px-8 sm:pt-8">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] text-[#9fb6d6] uppercase">
                    <Wordmark className="text-sm tracking-normal text-white normal-case" /><span aria-hidden>·</span>Article
                    {a.status === 'DRAFT' && <span className="rounded bg-[#ffc726] px-1.5 py-0.5 text-[10px] tracking-wider text-[#0b1f3a]">Draft</span>}
                  </div>
                  <h1 className="mt-3 text-2xl leading-tight font-extrabold tracking-tight sm:text-3xl">{a.title}</h1>
                  {a.dek && <p className="mt-3 font-serif text-lg leading-snug text-white/90 italic">{a.dek}</p>}
                  <p className="mt-3 text-sm font-semibold text-[#9fb6d6]">By <span className="text-white">{by}</span> · {date}</p>
                </div>
                <span className="hidden shrink-0 rounded-full bg-white p-3 sm:block"><Logo size={48} /></span>
              </div>
            </header>
            <div className="flex h-1.5" aria-hidden><i className="flex-1 bg-[var(--flag-green)]" /><i className="flex-1 bg-[var(--flag-red)]" /><i className="flex-1 bg-[var(--flag-blue)]" /></div>
            <div className="px-5 py-6 sm:px-8">
              {a.imageName && version.has(a.imageName) && (
                <figure className="mb-6">
                  {/* eslint-disable-next-line @next/next/no-img-element -- the article's own figure */}
                  <img src={figureUrl(a.imageName)} alt={a.imageCaption ?? ''} className="max-h-[32rem] w-full rounded-md border border-border object-contain" />
                  {(a.imageCaption || a.imageCredit) && <figcaption className="mt-1.5 text-xs text-muted-foreground">{a.imageCaption}{a.imageCredit && <span className="opacity-80"> {a.imageCredit}</span>}</figcaption>}
                </figure>
              )}
              <div className="brief-body font-serif"><Markdown figures>{body}</Markdown></div>
              {a.canonicalUrl && <p className="mt-8 border-t border-border pt-3 text-xs text-muted-foreground">Also published at <a className="underline" href={a.canonicalUrl} target="_blank" rel="noopener noreferrer">{a.canonicalUrl}</a>.</p>}
            </div>
          </article>

          {editor && (
            <section id="figures" className="panel p-4 text-sm">
              <h2 className="flex items-center gap-2 font-semibold"><ImagePlus className="h-4 w-4 text-primary" />Figures</h2>
              <p className="muted mt-0.5 text-xs">Images the article shows. Place one in the text with <code>![Caption](figures/name.png)</code>; the caption appears under it. One may be the featured figure, shown under the title. Images are re-encoded without their metadata, at most 2000 px wide.</p>
              {missing.length > 0 && <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">Missing: {missing.join(', ')}. Add these images or take them out of the text.</p>}
              {figures.length > 0 && (
                <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                  {figures.map((f) => (
                    <li key={f.name} className="flex gap-3 rounded-lg border border-border p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element -- the article's own figure */}
                      <img src={figureUrl(f.name)} alt="" className="h-16 w-24 shrink-0 rounded object-cover" />
                      <div className="min-w-0 flex-1 text-xs">
                        <div className="truncate font-medium" title={f.name}>{f.name}</div>
                        <div className="muted">{f.width}×{f.height} · {Math.round(f.bytes / 1024)} KB · {f.source === 'repo' ? 'repository' : 'uploaded'}{a.imageName === f.name ? ' · featured' : placed.has(f.name) ? ' · in the text' : ''}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <CopyButton text={`![Caption](figures/${f.name})`} label="Copy Markdown" className="btn h-6 px-1.5 text-[11px]" />
                          <form action={setArticleFeatured}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="name" value={a.imageName === f.name ? '' : f.name} /><button className="btn h-6 px-1.5 text-[11px]">{a.imageName === f.name ? 'Not featured' : 'Make featured'}</button></form>
                          {a.imageName !== f.name && !placed.has(f.name) && <form action={deleteArticleFigure}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="name" value={f.name} /><button className="btn btn-ghost h-6 px-1.5 text-[11px]">Remove</button></form>}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <form action={uploadArticleFigure} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={a.id} />
                <label className="text-xs font-medium">Image<input type="file" name="file" accept="image/png,image/jpeg,image/webp,image/gif" required className="mt-1 block text-xs" /></label>
                <label className="text-xs font-medium">Name (optional)<input name="name" className="mt-1 block rounded-lg border border-border bg-background px-2 py-1 text-xs" placeholder="assab-1908-line" /></label>
                <SubmitButton className="btn h-8" pendingText="Adding…">Add figure</SubmitButton>
              </form>
            </section>
          )}

          {items.length > 0 && (
            <section className="panel p-4 text-sm">
              <h2 className="font-semibold">Related posts</h2>
              <p className="muted mt-0.5 text-xs">The posts in erena this article answers. Internal: not part of the article.</p>
              <ul className="mt-2 divide-y divide-border">
                {items.map((it) => (
                  <li key={it.id} className="py-2">
                    <Link className="font-medium hover:text-primary" href={`/items/${it.id}`}>{it.title || it.oneLiner || it.id}</Link>
                    <span className="muted text-xs"> · {it.authorName || 'Author not stated'} · {it.platform}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {links && (
            <section id="links" className="panel p-4 text-sm">
              <h2 className="font-semibold">Link check</h2>
              <p className="muted mt-0.5 text-xs">
                {links.results.length} cited link{links.results.length === 1 ? '' : 's'} checked <Ago date={new Date(links.checkedAt)} />: {links.results.length - failed.length - byHand.length} reachable, {failed.length} failed, {byHand.length} to open by hand.
              </p>
              {failed.length + byHand.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {[...failed, ...byHand].map((r) => (
                    <li key={r.url} className="break-all">
                      <span className={`mr-2 text-xs font-semibold ${r.ok === false ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>{r.ok === false ? 'Failed' : 'Check by hand'}{r.status ? ` · ${r.status}` : ''}</span>
                      <a className="underline" href={r.url} target="_blank" rel="noopener noreferrer">{r.url}</a>
                      <span className="muted block text-xs">{r.note}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
