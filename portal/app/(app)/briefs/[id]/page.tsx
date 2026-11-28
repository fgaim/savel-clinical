import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileDown, Loader2, Mail, Pencil, RefreshCw, Send } from 'lucide-react';
import { approveCommunityBrief, regenerateBrief, saveBrief } from '@/app/actions';
import { getSetting } from '@/lib/settings';
import { Breadcrumbs, timeAgo } from '@/components/ui';
import { Toast } from '@/components/toast';
import { prisma } from '@/lib/prisma';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { briefView, GLANCE } from '@/lib/report';
import { Markdown } from '@/components/markdown';
import { AutoRefresh } from '@/components/auto-refresh';
import { SubmitButton } from '@/components/submit-button';
import { SplitButton } from '@/components/split-button';
import { EmailBrief } from '@/components/email-brief';
import { briefRegenerating, dailyEmailDue } from '@/lib/queue';
import { BriefEditForm } from '@/components/brief-edit-form';
import { Ago, When } from '@/components/when';
import { Logo, Wordmark } from '@/components/logo';
import { ListenButton } from '@/components/listen-button';
import { AskWarsay } from '@/components/chat/ask-warsay';
import { briefSpeech, speechHash } from '@/lib/speech';

const TREND: Record<string, string> = { rising: 'text-red-600 dark:text-red-400', new: 'text-violet-600 dark:text-violet-400', fading: 'text-sky-600 dark:text-sky-400' };
// The same queue the number counts: tapping a tile opens it.
const HREF = { rebut: '/queue/rebut', flag: '/queue/flag', amplify: '/queue/amplify', check: '/queue/rebut?view=check' } as const;

/** One brief, laid out like its PDF: a banner with the theme and numbers, then the editor's brief and sections. */
export default async function BriefPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sending?: string; error?: string; edit?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requireAuth(), params, searchParams]);
  const admin = hasRole(user.role, 'ADMIN');
  if (!(await prisma.brief.findUnique({ where: { id }, select: { id: true } }))) notFound();
  const v = await briefView(id);
  const b = v.brief;
  const editor = hasRole(user.role, 'EDITOR');
  // While a rebuild runs, the button says so and the page refreshes itself until it is done.
  const rebuilding = admin && (await briefRegenerating(id));
  // The daily brief is emailed a while after it is written, so editors can correct it first.
  const daily = b.kind === 'DAILY' && !b.archive;
  const emailDue = daily && editor && !b.emailedAt ? await dailyEmailDue(id) : null;
  // The weekly rollup reaches the community list only after an editor approves it (E142).
  const community = b.kind === 'WEEKLY' && !b.archive;
  const [c, subscribers, twoPerson] = community
    ? await Promise.all([
      prisma.brief.findUniqueOrThrow({ where: { id }, select: { markdown: true, editedAt: true, editedById: true, approvedAt: true, communitySentAt: true, communitySentTo: true, editedBy: { select: { name: true, email: true } }, approvedBy: { select: { name: true, email: true } } } }),
      prisma.subscriber.count({ where: { status: 'ACTIVE', weekly: true } }),
      getSetting<boolean>('publish.twoPersonRule'),
    ])
    : [null, 0, false];
  const who = (u: { name: string | null; email: string } | null) => u?.name || u?.email || 'someone';
  // The brief read aloud: one recording per version of its text (E185).
  const audioHash = speechHash(briefSpeech(b.markdown, b.kind, b.date));
  const audioReady = b.audioStatus === 'READY' && b.audioHash === audioHash;
  const editing = !!sp.edit && editor && (daily || (!!c && !c.communitySentAt && !c.approvedAt));
  return (
    <>
      <Breadcrumbs crumbs={[{ label: 'Situation briefs', href: '/briefs' }, { label: `${v.label} · ${v.dateStr}` }]} />
      {rebuilding && <><Toast variant="info">The brief is being rebuilt. This page updates when it is done.</Toast><AutoRefresh everyMs={5_000} forMs={30 * 60_000} /></>}
      {sp.sending && <Toast>Approved. It is going out to the community list now.</Toast>}
      {sp.error === 'twoPerson' && <Toast variant="error">You edited this rollup last, so another editor approves it (two-person rule).</Toast>}
      {sp.error === 'sent' && <Toast variant="error">This rollup has already gone to the community list and can no longer be edited.</Toast>}
      {sp.error === 'empty' && <Toast variant="error">The brief cannot be empty.</Toast>}
      {/* Actions beside the document on wide screens; above it, in a row, on narrow ones (E184). */}
      <div className="max-w-6xl lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-6">
        <aside aria-label="Brief actions" className="mb-4 space-y-3 lg:sticky lg:top-6 lg:mb-0">
          <div className="panel flex flex-wrap gap-2 p-3 lg:flex-col">
            <ListenButton audio={`/api/briefs/${b.id}/audio`} hash={audioHash} title={`${v.label} · ${v.dateLine}`} subtitle="Open the brief" href={`/briefs/${b.id}`} ready={audioReady} seconds={audioReady ? b.audioSeconds : null} className="btn btn-primary lg:w-full" />
            <div className="lg:w-full">
              <SplitButton
                fill
                href={`/api/briefs/${b.id}/pdf`}
                download
                label={<><FileDown className="h-4 w-4" />Download PDF</>}
                menuLabel="Other formats"
                options={editor ? [{ label: 'Markdown (.md)', href: `/api/briefs/${b.id}/md`, download: true, title: 'The brief as written, to edit or reuse' }, { label: 'HTML (.html)', href: `/api/briefs/${b.id}/html`, download: true, title: 'A self-contained web page' }] : []}
              />
            </div>
            <EmailBrief briefId={b.id} className="btn lg:w-full" />
            <AskWarsay kind="brief" id={b.id} label={`${v.label} · ${v.dateLine}`} className="btn lg:w-full" />
            {editor && !editing && (daily || (c && !c.communitySentAt && !c.approvedAt)) && <Link href={`/briefs/${b.id}?edit=1`} className="btn lg:w-full"><Pencil className="h-4 w-4" />Edit</Link>}
            {admin && (rebuilding
              ? <span className="btn cursor-default opacity-80 lg:w-full"><Loader2 className="h-4 w-4 animate-spin" />Regenerating…</span>
              : <form action={regenerateBrief} className="lg:w-full"><input type="hidden" name="id" value={b.id} /><SubmitButton className="btn w-full" title="Rebuild this brief for the same period (not emailed)" pendingText="Starting…"><RefreshCw className="h-4 w-4" />Regenerate</SubmitButton></form>)}
          </div>
          {daily && editor && (
            <section className="panel p-3 text-sm">
              <h2 className="flex items-center gap-2 font-medium"><Mail className="h-4 w-4 text-primary" />Daily email</h2>
              <p className="muted mt-1 text-xs">
                {b.emailedAt ? <>Emailed <Ago date={b.emailedAt} /> to members and subscribers who chose the daily brief. Edits now change this page and the PDF only.</>
                  : emailDue ? <>Goes out at <When date={emailDue} time /> to members and subscribers who chose the daily brief. Corrections saved before then are included.</>
                  : 'Not scheduled for email: it was rebuilt or built by hand.'}
                {b.editedAt ? <> Edited <Ago date={b.editedAt} />.</> : null}
              </p>
            </section>
          )}
          {c && editor && (
            <section className="panel p-3 text-sm">
              <h2 className="flex items-center gap-2 font-medium"><Send className="h-4 w-4 text-primary" />Community rollup</h2>
              <p className="muted mt-1 text-xs">
                {c.communitySentAt ? `Sent ${timeAgo(c.communitySentAt)} to ${c.communitySentTo} subscriber${c.communitySentTo === 1 ? '' : 's'} · approved by ${who(c.approvedBy)}`
                  : c.approvedAt ? `Approved by ${who(c.approvedBy)}; sending…`
                  : `Not sent. ${subscribers} subscriber${subscribers === 1 ? '' : 's'} will receive it once an editor approves.${c.editedAt ? ` Edited ${timeAgo(c.editedAt)} by ${who(c.editedBy)}.` : ''}`}
              </p>
              {!c.communitySentAt && !c.approvedAt && (
                <form action={approveCommunityBrief} className="mt-2">
                  <input type="hidden" name="id" value={b.id} />
                  <button className="btn btn-primary w-full" disabled={!subscribers || (twoPerson && c.editedById === user.id)} title={twoPerson && c.editedById === user.id ? 'You edited it last: another editor approves' : undefined}>Approve and send</button>
                </form>
              )}
            </section>
          )}
        </aside>
        <div className="min-w-0">
          {editing && (
            <section className="panel mb-4 p-4 text-sm">
              <BriefEditForm id={b.id} markdown={c ? c.markdown : b.markdown} note={c ? `Keep links pointing to the original posts.${twoPerson ? ' After you save, another editor approves it.' : ''}` : 'Keep links pointing to the original posts. The tiles count the posts listed under Rebut, Flag, Amplify and Check.'} />
            </section>
          )}
          <article className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <header className="bg-[#0b1f3a] px-5 pt-6 pb-5 text-white sm:px-8 sm:pt-8">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] text-[#9fb6d6] uppercase">
                    <Wordmark className="text-sm tracking-normal text-white normal-case" /><span aria-hidden>·</span>Situation brief
                  </div>
                  <h1 className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">{v.kindWord} <span className="text-[#ffc726]">{v.kindWord === 'Daily' ? 'Brief' : 'Digest'}</span></h1>
                  <p className="mt-1 font-semibold">{v.dateLine}</p>
                </div>
                <span className="hidden shrink-0 rounded-full bg-white p-3 sm:block"><Logo size={56} /></span>
              </div>
              {v.theme && <p className="mt-5 font-serif text-lg leading-snug text-white/95 italic sm:text-xl">{v.theme}</p>}
            </header>
            <div className="flex h-1.5" aria-hidden><i className="flex-1 bg-[var(--flag-green)]" /><i className="flex-1 bg-[var(--flag-red)]" /><i className="flex-1 bg-[var(--flag-blue)]" /></div>

            <div className="px-5 py-6 sm:px-8">
              <p className="max-w-3xl text-sm text-muted-foreground">{v.intro}</p>
              {v.basis && <p className="mt-2 text-xs text-muted-foreground">{v.basis}</p>}
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {GLANCE.map((g) => (
                  <Link key={g.key} href={HREF[g.key]} className="rounded-lg border border-border border-t-[3px] px-3 py-2 transition-colors hover:bg-muted/50" style={{ borderTopColor: g.color }}>
                    <div className="text-2xl font-bold tabular-nums">{v.counts[g.key]}</div>
                    <div className="text-[11px] tracking-wider text-muted-foreground uppercase">{g.label}</div>
                  </Link>
                ))}
              </div>

              {v.moving.length > 0 && b.kind === 'DAILY' && (
                <section className="mt-5 rounded-r-lg border-l-[3px] border-[var(--flag-blue)] bg-[var(--flag-blue)]/5 p-3">
                  <h2 className="text-sm font-semibold">Narratives on the move</h2>
                  <ul className="mt-2 divide-y divide-border text-sm">
                    {v.moving.map((r) => (
                      <li key={r.storyKey} className="grid grid-cols-[1fr_auto] gap-x-3 py-1 leading-snug sm:grid-cols-[1fr_6rem_12rem]">
                        <span className="truncate">{r.title}</span>
                        <span className={`font-semibold capitalize ${TREND[r.trend] ?? ''}`}>{r.trend}</span>
                        <span className="col-span-2 text-xs text-muted-foreground sm:col-span-1 sm:text-sm">{r.weekly.at(-1)} this week · {r.sources} source{r.sources === 1 ? '' : 's'}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <div className="brief-body mt-6 font-serif">
                <Markdown>{v.body}</Markdown>
              </div>
              <p className="mt-8 border-t border-border pt-3 text-xs text-muted-foreground">Prepared by erena.fyi from public sources. Assessments are preliminary until the team has reviewed them; links go to the original posts.</p>
            </div>
          </article>
        </div>
      </div>
    </>
  );
}
