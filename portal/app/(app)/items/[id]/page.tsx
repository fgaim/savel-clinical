import { SplitButton } from '@/components/split-button';
import { AskWarsay } from '@/components/chat/ask-warsay';
import { Fragment, Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { moveItem, voteItem, closeItem, reopenItem, requestDraft, retriage, setPick, undoReview, toggleBookmark } from '@/app/actions';
import { ACTION_META, ActionBadge, Badge, HarmBadge, StanceBadge, VeracityBadge, PageHeader, crumbText, needsFactCheck } from '@/components/ui';
import { DraftCard } from '@/components/draft-card';
import { PublishForm } from '@/components/publish-form';
import { nextStep } from '@/lib/next-step';
import { Discussion, People } from '@/components/discussion';
import { RefreshWhileWaiting } from '@/components/refresh-while-waiting';
import { FactCheckPanel } from '@/components/fact-check-panel';
import { wantsFactCheck } from '@/lib/pipeline/fact-check';
import { getSetting } from '@/lib/settings';
import { Toast } from '@/components/toast';
import { SubmitButton } from '@/components/submit-button';
import { ItemQueueNav } from '@/components/item-nav';
import { ArrowRightCircle, Clock, CheckCircle2, ArrowBigUp, X, RotateCcw, Reply, Undo2, ShieldCheck, Bookmark, Plus, Repeat } from 'lucide-react';
import { priorAnswers } from '@/lib/pipeline/resurface';
import { ResponseForm, ResponseList, PostedDraftForm } from '@/components/responses';
import { queueWhere, QUEUE_ORDER, RESPONSE_WINDOW_DAYS } from '@/lib/queues';
import { LANGUAGES } from '@/lib/draft-options';
import { ClaimEvidence, ClaimList, type ClaimRow } from '@/components/claim-evidence';
import { narrativeCuration, titleOf } from '@/lib/narratives';
import { Ago } from '@/components/when';
import { ItemPost } from '@/components/item-post';

const DRAFTS = [
  { kind: 'SHORT_REPLY', label: 'Short reply', hint: 'Concise reply (≤280 chars) or Community Note with 1–2 citations', forAction: 'REBUT' },
  { kind: 'REBUTTAL_THREAD', label: 'Rebuttal thread', hint: 'Numbered 4–7 post thread dismantling claims point-by-point', forAction: 'REBUT' },
  { kind: 'ARTICLE', label: 'Article', hint: 'Structured 400–800 word dossier with headline and evidence sections', forAction: 'REBUT' },
  { kind: 'PLATFORM_REPORT', label: 'Platform report', hint: 'Formal Trust & Safety ToS violation report with snapshot hash', forAction: 'FLAG' },
  { kind: 'SHARE_POST', label: 'Share post', hint: 'Short commentary post to amplify accurate coverage', forAction: 'AMPLIFY' },
] as const;

const STAGES = ['Pending review', 'In drafting', 'Approved', 'Dispatched / Closed'] as const;

function editorialStageIndex(it: {
  closedAt: Date | null;
  reviewStatus: string;
  drafts: { status: string }[];
  responses: { id: string }[];
  factChecks: { status: string }[];
}): number {
  if (it.closedAt || it.responses.length > 0 || it.drafts.some((d) => d.status === 'USED')) return 3;
  if (it.drafts.some((d) => d.status === 'APPROVED')) return 2;
  if (it.drafts.some((d) => d.status === 'DRAFT') || it.factChecks.some((f) => f.status === 'PROPOSED' || f.status === 'APPLIED' || f.status === 'ACCEPTED') || it.reviewStatus !== 'PENDING') return 1;
  return 0;
}

/** An item's parent is the Respond queue it belongs to; anything else lives in the Live Feed. */
function itemCrumbs(action: string | null, title: string) {
  const queue = action === 'REBUT' || action === 'FLAG' || action === 'AMPLIFY' ? action : null;
  return [queue ? { label: ACTION_META[queue].label, href: `/queue/${queue.toLowerCase()}` } : { label: 'Live Feed', href: '/feed' }, { label: crumbText(title) }];
}

export default async function ItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ drafting?: string; draftReady?: string; checking?: string; checkReady?: string; error?: string; responded?: string; did?: string; to?: string; prev?: string }>;
}) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireAuth()]);
  const it = await prisma.item.findUnique({
    where: { id },
    include: {
      source: true,
      entity: true,
      capturedBy: { select: { name: true, email: true } },
      reviewedBy: { select: { name: true, email: true } },
      factChecks: { orderBy: { createdAt: 'desc' }, include: { reviewedBy: { select: { name: true, email: true } } } },
      comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, name: true, email: true, image: true } } } },
      assignees: { orderBy: { createdAt: 'asc' }, include: { user: { select: { id: true, name: true, email: true, image: true, expertise: true } } } },
      drafts: { orderBy: { createdAt: 'desc' } },
      votes: { orderBy: { createdAt: 'asc' }, include: { user: { select: { name: true, email: true } } } },
      bookmarks: { where: { userId: user.id }, select: { userId: true } },
      responses: { orderBy: { createdAt: 'desc' }, include: { user: { select: { name: true, email: true } } } },
      closedBy: { select: { name: true, email: true } },
      claimOccurrences: { include: { claim: true } },
      watchTopic: { select: { name: true, tag: true } },
    },
  });
  if (!it) notFound();
  // Articles that answer this post (E209).
  const answeredIn = await prisma.article.findMany({ where: { itemIds: { has: it.id } }, select: { id: true, title: true, status: true }, orderBy: { date: 'desc' } });
  const claimRows: ClaimRow[] = it.claims.map((c, i) => {
    const occ = it.claimOccurrences.find((o) => o.text.trim() === c.trim().replace(/^["'“”‘’]+|["'“”‘’.]+$/g, '').trim()) ?? it.claimOccurrences[i];
    return { text: c, claimId: occ?.claim.id, seen: occ?.claim.occurrenceCount, verdict: occ?.claim.veracity ?? null, reviewed: !!occ?.claim.veracitySetById };
  });

  const action = it.finalAction ?? it.action;
  const respondable = it.status === 'TRIAGED' && (action === 'REBUT' || action === 'FLAG' || action === 'AMPLIFY');
  const queueSiblings = respondable && !it.closedAt
    ? await prisma.item.findMany({
        where: queueWhere(action, action === 'REBUT' && needsFactCheck(it) ? (it.factChecks.length ? 'check' : 'checking') : 'todo'),
        select: { id: true },
        orderBy: QUEUE_ORDER,
        take: 200,
      })
    : [];
  const qIdx = queueSiblings.findIndex((s) => s.id === it.id);
  // Claims of this post the team already answered elsewhere: reuse beats starting over.
  const answered = await priorAnswers([...new Set(it.claimOccurrences.map((o) => o.claimId))], it.id);
  const prevId = qIdx > 0 ? queueSiblings[qIdx - 1].id : null;
  const nextId = qIdx >= 0 && qIdx < queueSiblings.length - 1 ? queueSiblings[qIdx + 1].id : null;

  const [team, sameStory, cur] = await Promise.all([
    prisma.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, email: true, image: true, expertise: true }, orderBy: { name: 'asc' } }),
    it.storyKey ? prisma.item.count({ where: { storyKey: it.storyKey, id: { not: it.id } } }) : Promise.resolve(0),
    it.storyKey ? narrativeCuration() : Promise.resolve(null),
  ]);
  const canReview = hasRole(user.role, 'EDITOR');
  const isAdmin = hasRole(user.role, 'ADMIN');
  const canPublish = hasRole(user.role, 'EDITOR') && (await getSetting<boolean>('public.siteEnabled'));
  const llm = await getSetting<boolean>('llm.enabled');
  const autoDraft = llm && (await getSetting<boolean>('drafts.auto'));
  const autoFactCheck = llm && (await getSetting<boolean>('factcheck.auto'));
  const step = nextStep({ ...it, responses: it.responses.length }, { autoDraft, autoFactCheck });
  const here = `/items/${it.id}`;
  const voted = it.votes.some((v) => v.userId === user.id);
  const bookmarked = it.bookmarks.length > 0;
  const pastWindow = it.occurredAt.getTime() < Date.now() - RESPONSE_WINDOW_DAYS * 86_400_000;
  const showFactCheck = it.factChecks.length > 0 || wantsFactCheck(action, it.veracity);
  const StepIcon = step.tone === 'done' ? CheckCircle2 : step.tone === 'wait' ? Clock : ArrowRightCircle;
  const stageIdx = editorialStageIndex(it);
  const isRootUrl = (() => {
    try {
      const u = new URL(it.url);
      return (u.pathname === '/' || u.pathname === '') && !u.search;
    } catch {
      return false;
    }
  })();

  return (
    <>
      <PageHeader
        crumbs={itemCrumbs(action, it.title || it.oneLiner || 'Item')}
        title={it.title || 'Untitled item'}
        subtitle={<>{it.platform}{it.source ? ` · ${it.source.name}` : ''} · {it.publishedAt && <>posted <Ago date={it.occurredAt} /> · </>}collected <Ago date={it.collectedAt} /></>}
      >
        <ItemQueueNav prevId={prevId} nextId={nextId} queueLabel={respondable ? ACTION_META[action].label : null} />
        <AskWarsay kind="item" id={it.id} label={it.oneLiner || it.title || it.url} />
        <SplitButton
          href={it.url}
          external
          title={isRootUrl ? 'Search engine recorded only the site root URL, not a specific article path' : 'Open original post in a new tab'}
          label={isRootUrl ? 'Open site (root URL) ↗' : 'Open original ↗'}
          menuLabel="More link options"
          options={[
            { label: 'Copy original link', copy: it.url, title: it.url },
            // { label: 'Copy erena link', copy: `/items/${it.id}`, title: 'Link to this item for teammates' },
            ...(it.archiveUrl ? [{ label: 'Open Wayback copy', href: it.archiveUrl, external: true }, { label: 'Copy Wayback link', copy: it.archiveUrl }] : []),
          ]}
        />
        <SplitButton
          href={`/api/items/${it.id}/packet`}
          title="Download the evidence packet (Markdown)"
          label="Evidence packet ↓"
          menuLabel="More evidence downloads"
          options={[
            ...(it.snapshotPath ? [{ label: 'Download HTML snapshot', href: `/api/items/${it.id}/snapshot`, download: true }] : []),
            ...(it.screenshotPath ? [{ label: 'Download screenshot', href: `/api/items/${it.id}/screenshot`, download: true }] : []),
            ...(it.snapshotSha256 ? [{ label: 'Copy snapshot SHA-256', copy: it.snapshotSha256, title: it.snapshotSha256 }] : []),
          ]}
        />
        <form action={toggleBookmark}>
          <input type="hidden" name="id" value={it.id} />
          <button
            type="submit"
            className={`btn px-2.5 ${bookmarked ? 'border-primary/50 bg-primary/10 text-primary' : ''}`}
            aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark item'}
            aria-pressed={bookmarked}
            title={bookmarked ? 'Bookmarked (click to remove)' : 'Bookmark to return to later'}
          >
            <Bookmark className={`h-4 w-4 ${bookmarked ? 'fill-current' : ''}`} />
          </button>
        </form>
      </PageHeader>

      {(step.tone === 'wait' || sp.drafting || sp.checking === '1') && (
        <RefreshWhileWaiting
          draftCount={it.drafts.length}
          factCheckCount={it.factChecks.length}
          drafting={Boolean(sp.drafting)}
          checking={sp.checking === '1'}
        />
      )}
      {sp.draftReady && <Toast>Your draft is ready below. Check sentences against the cited passages before approving.</Toast>}
      {sp.checkReady && <Toast>The agent fact-check is ready to review below.</Toast>}
      {sp.did && (
        <Toast
          action={sp.prev && canReview ? (
            <form action={undoReview}>
              <input type="hidden" name="id" value={it.id} /><input type="hidden" name="prev" value={sp.prev} /><input type="hidden" name="next" value={here} />
              <button className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2.5 py-1 text-xs font-semibold hover:opacity-80"><Undo2 className="h-3.5 w-3.5" />Undo</button>
            </form>
          ) : undefined}
        >
          {({ ignored: 'Ignored: it is now No action and stays in the Live Feed.', closed: 'Closed as handled.', saved: 'Saved.' } as Record<string, string>)[sp.did] ?? `Moved to ${ACTION_META[sp.to as keyof typeof ACTION_META]?.label ?? 'another list'}.`}
        </Toast>
      )}
      {sp.error && (
        <Toast variant="error">
          {({
            redraft: 'Choose a register or write an instruction for the redraft.',
            twoPerson: 'Two-person rule: someone other than the approver must publish this draft.',
            notApproved: 'Only approved drafts can be posted or published.',
            publishForm: 'A headline (8+ characters) and summary (20+) are required.',
            response: 'The link must be a full web address (https://…).',
            notYours: 'You can only remove a response you recorded.',
            assignee: 'Could not assign that team member.',
          } as Record<string, string>)[sp.error] ?? 'Something went wrong.'}
        </Toast>
      )}
      {sp.responded && <Toast>Thanks. Your response is recorded; the item stays open for others.</Toast>}

      {/* Top Editorial Command & Stage Bar */}
      <section className={`panel mb-5 p-4 ${step.tone === 'act' ? 'border-primary/50 bg-primary/5' : ''}`} aria-label="Editorial status and next step">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3">
          <ol className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="Editorial workflow stage">
            {STAGES.map((label, idx) => {
              const active = idx === stageIdx;
              const done = idx < stageIdx;
              return (
                <li key={label} className="flex items-center gap-1.5">
                  {idx > 0 && <span className="text-muted-foreground/40" aria-hidden>→</span>}
                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${active ? 'bg-primary text-primary-foreground' : done ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>
                    {done && <CheckCircle2 className="h-3 w-3" />}
                    {label}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {it.reviewedBy && (
              <span>
                Reviewed by <strong className="font-medium text-foreground">{it.reviewedBy.name ?? it.reviewedBy.email}</strong>
                {it.reviewedAt && <> · <Ago date={it.reviewedAt} /></>} ({it.reviewStatus.toLowerCase()})
              </span>
            )}
            {qIdx >= 0 && <span>· #{qIdx + 1} of {queueSiblings.length} in queue</span>}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <StepIcon className={`mt-0.5 h-5 w-5 shrink-0 ${step.tone === 'act' ? 'text-primary' : 'text-muted-foreground'}`} />
            <div>
              <div className="label">Next step</div>
              <p className="font-medium">{step.title}</p>
              <p className="text-sm text-muted-foreground">{step.detail}</p>
              {it.reviewNote && <p className="mt-1 text-xs italic text-muted-foreground">Reviewer note: “{it.reviewNote}”</p>}
            </div>
          </div>

          {canReview && it.status === 'TRIAGED' && (
            <div className="flex flex-wrap items-center gap-2">
              {respondable && !it.closedAt && (
                <form action={voteItem}>
                  <input type="hidden" name="id" value={it.id} />
                  <SubmitButton className={`btn h-8 ${voted ? 'border-primary/50 bg-primary/10 text-primary' : ''}`} title={voted ? 'Take back your +1' : '+1: this needs action. Raises it for the team.'}>
                    <ArrowBigUp className={`h-4 w-4 ${voted ? 'fill-current' : ''}`} />{it.votes.length || '+1'}
                  </SubmitButton>
                </form>
              )}
              {!it.closedAt && (
                <form action={moveItem} className="flex flex-wrap items-center gap-1.5">
                  <input type="hidden" name="id" value={it.id} /><input type="hidden" name="next" value={here} />
                  <select className="input h-8 w-auto py-0 text-xs" name="action" defaultValue={action ?? 'NO_ACTION'} aria-label="Move to queue">
                    {Object.entries(ACTION_META).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
                  </select>
                  <input className="input h-8 w-40 text-xs" name="note" placeholder="Note (optional)" maxLength={1000} />
                  <SubmitButton className="btn h-8 text-xs" title="Put the item in the chosen list">Move</SubmitButton>
                </form>
              )}
              {respondable && !it.closedAt && (
                <form action={closeItem}>
                  <input type="hidden" name="id" value={it.id} /><input type="hidden" name="next" value={here} />
                  <SubmitButton className="btn h-8 text-xs" title={it.responses.length ? 'Handled enough: close it with its responses.' : 'No response needed: it becomes No action and stays in the Live Feed.'}>
                    <X className="h-4 w-4" />Close
                  </SubmitButton>
                </form>
              )}
              {it.closedAt && (
                <form action={reopenItem}>
                  <input type="hidden" name="id" value={it.id} /><input type="hidden" name="next" value={here} />
                  <input type="hidden" name="action" value={action === 'REBUT' || action === 'FLAG' || action === 'AMPLIFY' ? action : (it.action === 'FLAG' || it.action === 'AMPLIFY' ? it.action : 'REBUT')} />
                  <SubmitButton className="btn h-8 text-xs"><RotateCcw className="h-4 w-4" />Reopen</SubmitButton>
                </form>
              )}
              <form action={retriage}>
                <input type="hidden" name="id" value={it.id} />
                <SubmitButton className="btn btn-ghost h-8 text-xs" pendingText="Retriaging…">Re-run triage</SubmitButton>
              </form>
            </div>
          )}
        </div>
      </section>

      {/* Split-Screen Forensic Workbench (Spec §5.4): Source & Record on the Left, Drafting & Response on the Right */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* LEFT PANE: Original External Post, Forensic Preservation & Ground-Truth Record (scrolls naturally with the page) */}
        <div className="space-y-4 lg:col-span-5">
          {/* The post comes before the assessment (E208). */}
          <ItemPost it={it} isRootUrl={isRootUrl} />
          {answeredIn.length > 0 && (
            <section className="panel p-3 text-sm" aria-label="Answered in">
              <span className="label">Answered in</span>
              <ul className="mt-1 space-y-0.5">
                {answeredIn.map((x) => <li key={x.id}><Link className="font-medium hover:text-primary" href={`/articles/${x.id}`}>{x.title}</Link>{x.status === 'DRAFT' && <span className="muted text-xs"> · draft</span>}</li>)}
              </ul>
            </section>
          )}

          <section className="panel p-4" aria-label="Assessment">
            <h2 className="mb-2 font-semibold">Assessment</h2>
            <div className="flex flex-wrap gap-1.5 text-xs">
              <ActionBadge action={action} />
              <HarmBadge harm={it.harm} />
              <VeracityBadge v={it.veracity} />
              <StanceBadge s={it.stance} />
              {it.target && <Badge cls="bg-zinc-500/10">{it.target.toLowerCase().replace('_', ' ')}</Badge>}
              {it.topics.map((t) => <Badge key={t} cls="bg-zinc-500/10 muted">{t}</Badge>)}
            </div>
            {it.oneLiner && <p className="mt-3 leading-snug">{it.oneLiner}</p>}
            {it.whyItMatters && <p className="muted mt-2 text-sm"><span className="font-medium text-foreground">Why it matters:</span> {it.whyItMatters}</p>}
            {it.storyKey && cur && (
              <p className="mt-3 text-sm">
                Narrative: <Link className="font-medium underline" href={`/narratives/${it.storyKey}`}>{titleOf(it.storyKey, cur)}</Link>
                {sameStory ? <span className="muted"> · <Link className="underline" href={`/feed?story=${it.storyKey}`}>{sameStory} related {sameStory === 1 ? 'post' : 'posts'}</Link></span> : null}
              </p>
            )}
            {it.status === 'NEW' && <p className="muted mt-3 text-sm">Awaiting triage…</p>}
            {it.status === 'FAILED' && <p className="mt-3 text-sm text-red-600">Triage failed. Click Re-run triage above.</p>}

          </section>

          <details className="panel p-4 text-sm">
            <summary className="disclosure">
              <span className="flex items-center gap-1.5 font-semibold text-foreground"><ShieldCheck className="h-4 w-4 text-primary" />Forensic preservation</span>
              <span className="text-xs">{[it.snapshotPath && 'snapshot', it.archiveUrl && 'Wayback', it.screenshotPath && 'screenshot'].filter(Boolean).join(' · ') || 'none'}</span>
            </summary>
            {it.snapshotAt || it.screenshotPath ? (
              <ul className="mt-2 space-y-1.5">
                {it.snapshotPath && (
                  <li>
                    <a className="font-medium underline" href={`/api/items/${it.id}/snapshot`}>Download archived HTML snapshot ↓</a>{' '}
                    <span className="muted text-xs">· <Ago date={it.snapshotAt} /></span>
                    {it.snapshotSha256 && <div className="muted mt-0.5 font-mono text-[10px] break-all">SHA-256: {it.snapshotSha256}</div>}
                  </li>
                )}
                {it.archiveUrl && <li><a className="underline" href={it.archiveUrl} target="_blank" rel="noopener noreferrer">Wayback Machine copy ↗</a></li>}
                {it.screenshotPath && (
                  <li className="pt-1">
                    <a href={`/api/items/${it.id}/screenshot`} target="_blank" rel="noopener noreferrer">
                      <img src={`/api/items/${it.id}/screenshot`} alt="Screenshot captured by the analyst" className="max-h-64 w-full rounded-lg border border-border object-contain bg-black/5" />
                    </a>
                  </li>
                )}
                {it.snapshotError && <li className="muted text-xs">{it.snapshotError}</li>}
              </ul>
            ) : (
              <p className="muted mt-1.5 text-xs">{action && ['REBUT', 'FLAG'].includes(action) ? 'Forensic HTML snapshot queued…' : 'Not snapshotted (no action needed).'}</p>
            )}
          </details>

          {answered.length > 0 && (
            <section className="panel border-primary/40 bg-primary/5 p-4">
              <h2 className="flex items-center gap-2 font-semibold"><Repeat className="h-4 w-4 text-primary" />Answered before</h2>
              <p className="muted mb-3 text-xs">This post repeats {answered.length === 1 ? 'a claim' : 'claims'} the team already answered. Reuse the earlier work.</p>
              <ul className="space-y-3 text-sm">
                {answered.map((a) => (
                  <li key={a.claimId}>
                    <Link className="font-medium hover:underline" href={`/claims/${a.claimId}`}>“{a.claimText}”</Link>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      {a.factCheck && <Link className="text-primary hover:underline" href={`/items/${a.factCheck.itemId}`}>Accepted fact-check: {a.factCheck.verdict.toLowerCase()} →</Link>}
                      {a.rebuttals && <Link className="text-primary hover:underline" href={`/claims/${a.claimId}`}>{a.rebuttals.count} approved rebuttal{a.rebuttals.count === 1 ? '' : 's'} to reuse →</Link>}
                      {a.publication && <a className="text-primary hover:underline" href={`/p/fact-checks/${a.publication.slug}`} target="_blank" rel="noopener noreferrer">Published: {a.publication.title} ↗</a>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {claimRows.length > 0 && (
            <section className="panel p-4">
              <h2 className="font-semibold">Claims against the record</h2>
              <p className="muted mb-3 text-xs">Each claim extracted from the post, paired with the Ground-Truth Archive passages that bear on it most.</p>
              <Suspense fallback={<ClaimList claims={claimRows} />}><ClaimEvidence claims={claimRows} /></Suspense>
            </section>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <details className="panel p-4 text-sm">
              <summary className="disclosure">
                <span className="font-semibold text-foreground">Attribution & Signals</span>
                <span className="text-xs tabular-nums">score {it.score.toFixed(2)}</span>
              </summary>
              <p className="mt-1.5">{[it.authorName, it.authorHandle].filter(Boolean).join(' · ') || <span className="muted">No stated author.</span>}</p>
              {it.entity && <p className="mt-1">Actor: <Link className="underline" href={`/entities/${it.entity.id}`}>{it.entity.displayName}</Link> <span className="muted">({it.entity.status.toLowerCase()})</span></p>}
              {it.capturedBy && <p className="muted mt-1 text-xs">Captured by {it.capturedBy.name ?? it.capturedBy.email}</p>}
              <dl className="mt-3 grid grid-cols-2 gap-1 border-t border-border pt-2 text-xs">
                <dt className="muted">Priority score</dt><dd className="tabular-nums font-medium">{it.score.toFixed(2)}</dd>
                <dt className="muted">Relevance / Sig.</dt><dd className="tabular-nums">{it.relevance ?? '-'} / {it.significance ?? '-'}</dd>
                <dt className="muted">Cross-sighted</dt><dd className="tabular-nums">{it.alsoSeenIn.length}</dd>
                {Object.entries((it.signals ?? {}) as Record<string, number>).map(([k, v]) => (<Fragment key={k}><dt className="muted">{k}</dt><dd className="tabular-nums">{v}</dd></Fragment>))}
                {isAdmin && <><dt className="muted">Triage model</dt><dd className="truncate">{it.triageModel ?? '-'}</dd></>}
              </dl>
            </details>

            <div className="space-y-4">
              <People itemId={it.id} topics={it.topics} text={[it.title, it.oneLiner, ...it.claims, it.text.slice(0, 4000)].filter(Boolean).join(' ')} assignees={it.assignees} team={team} me={user.id} />

              <section className="panel p-4 text-sm">
                <h2 className="font-semibold">Feature as team choice</h2>
                <p className="muted mt-0.5 text-xs">Pin this post into the next Situation Brief or boost its rank in the team queues.</p>
                {it.watchTopic && <p className="muted mt-1 text-xs">Matches watch topic “{it.watchTopic.name}” ({it.watchTopic.tag.toLowerCase()})</p>}
                <form action={setPick} className="mt-2 space-y-2">
                  <input type="hidden" name="id" value={it.id} />
                  <select className="input h-8 py-0 text-xs" name="pick" defaultValue={it.pick ?? ''}>
                    <option value="">No pick (normal ranking)</option>
                    <option value="MUST">Must cover — include in next Situation Brief (+4 rank)</option>
                    <option value="CONSIDER">Consider — boost priority in queues (+2 rank)</option>
                  </select>
                  <input className="input h-8 text-xs" name="pickNote" placeholder="Why (shown to the team)" defaultValue={it.pickNote ?? ''} />
                  <SubmitButton className="btn h-8 text-xs" pendingText="Saving…">Save pick</SubmitButton>
                </form>
              </section>
            </div>
          </div>
        </div>

        {/* RIGHT PANE: AI Forensic Breakdown, Drafting Workbench, Dispatched Responses & Discussion */}
        <div className="space-y-4 lg:col-span-7">
          {showFactCheck && (
            <FactCheckPanel
              showModel={isAdmin}
              itemId={it.id}
              targetsEritrea={it.target === 'ERITREA_TARGETED'}
              checks={it.factChecks}
              canDecide={canReview}
              canAsk={llm}
              checking={sp.checking === '1' && !it.factChecks.some((f) => f.status === 'PROPOSED')}
            />
          )}

          <section className="panel p-4">
            <div>
              <h2 className="font-semibold">Drafts & Response Workbench</h2>
              <p className="muted mt-0.5 text-xs">
                Grounded strictly in the verified archive. Click a format below to generate a new draft (existing drafts are kept):
              </p>
            </div>
            <div className="mt-3 rounded-lg border border-border bg-[var(--panel-2)] p-2.5">
              <div className="label mb-1.5">Generate new draft</div>
              <form action={requestDraft} className="flex flex-wrap gap-1.5">
                <input type="hidden" name="id" value={it.id} />
                {DRAFTS.map((d) => {
                  const recommended = d.forAction === action;
                  return (
                    <SubmitButton
                      key={d.kind}
                      className={`btn h-8 text-xs ${recommended ? 'border-primary/40 bg-primary/5 text-primary' : ''}`}
                      name="kind"
                      value={d.kind}
                      title={d.hint}
                      pendingText="Queueing…"
                    >
                      <Plus className="h-3.5 w-3.5" />{d.label}
                    </SubmitButton>
                  );
                })}
              </form>
              <p className="muted mt-1.5 text-[11px]">
                {action === 'FLAG'
                  ? 'Recommended for Flag: Platform report (cites the platform ToS clause and forensic snapshot hash).'
                  : action === 'AMPLIFY'
                    ? 'Recommended for Amplify: Share post (short commentary to share accurate coverage).'
                    : 'Recommended for Rebut: Short reply (≤280 chars / Community Note), Rebuttal thread (4–7 posts), or Article (400–800w dossier).'}
              </p>
            </div>
            <details className="mt-2 text-sm">
              <summary className="disclosure text-xs">More formats & languages: letter to the editor, academic response, Tigrinya/Arabic translation</summary>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <form action={requestDraft} className="flex flex-wrap gap-2">
                  <input type="hidden" name="id" value={it.id} />
                  <SubmitButton className="btn h-8 text-xs" name="kind" value="LETTER_TO_EDITOR" title="To the outlet that published it">Letter to the editor</SubmitButton>
                  <SubmitButton className="btn h-8 text-xs" name="kind" value="ACADEMIC_RESPONSE" title="A scholarly reply to a paper or policy analysis">Academic response</SubmitButton>
                </form>
                <form action={requestDraft} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={it.id} /><input type="hidden" name="kind" value="TRANSLATION" />
                  <select name="lang" className="input h-8 w-auto py-0 text-xs" aria-label="Language">
                    {Object.entries(LANGUAGES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                  </select>
                  <SubmitButton className="btn h-8 text-xs" title="A faithful summary of the post in that language, for sharing">Translate summary</SubmitButton>
                </form>
              </div>
            </details>
            {sp.drafting && <p className="muted mt-2 rounded-md bg-primary/5 px-3 py-2 text-xs text-primary">Draft requested. It appears here automatically when ready, usually within a minute.</p>}
            <div className="mt-3 space-y-4">
              {it.drafts.map((d) => (
                <DraftCard key={d.id} d={d} next={here} editable canApprove={canReview} showModel={isAdmin}>
                  {respondable && !it.closedAt && (d.status === 'APPROVED' || d.status === 'USED') && <PostedDraftForm itemId={it.id} draftId={d.id} action={action} />}
                  {canPublish && <PublishForm d={d} claimText={it.claimOccurrences[0]?.claim.canonicalText} />}
                </DraftCard>
              ))}
              {!it.drafts.length && !sp.drafting && <p className="muted py-4 text-center text-sm">No drafts yet. Choose a format above to generate a cited draft.</p>}
            </div>
          </section>

          {(respondable || it.responses.length > 0) && (
            <section id="responses" className="panel scroll-mt-20 p-4">
              <h2 className="flex items-center gap-2 font-semibold">
                <Reply className="h-4 w-4 text-primary" />Dispatched responses
                {it.responses.length ? <span className="text-sm font-normal text-muted-foreground">({it.responses.length})</span> : null}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {action === 'FLAG'
                  ? 'Report the post to the platform yourself using the evidence packet, then record it here.'
                  : action === 'AMPLIFY'
                    ? 'Share or translate it on your own accounts, then record it here.'
                    : 'Reply where the claim was made with the approved draft or your own sourced answer, then record it here.'}{' '}
                Several members responding is welcome.
              </p>
              <div className="mt-3"><ResponseList responses={it.responses} me={user.id} isAdmin={isAdmin} /></div>
              {respondable && !it.closedAt && (
                <div className={it.responses.length ? 'mt-4 border-t border-border pt-4' : 'mt-3'}>
                  <ResponseForm itemId={it.id} action={action} />
                </div>
              )}
            </section>
          )}

          <Discussion itemId={it.id} comments={it.comments} team={team} me={user.id} isAdmin={isAdmin} />
        </div>
      </div>
    </>
  );
}
