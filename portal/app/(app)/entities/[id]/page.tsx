import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import { GitMerge, Undo2 } from 'lucide-react';
import { followEntity, unfollowEntity, setEntityStance, setEntityStatus, updateEntity, linkAccount, mergeEntity, markNotSameEntity, undoEntityMerge } from '@/app/actions';
import { ItemRow } from '@/components/item-row';
import { Toast } from '@/components/toast';
import { Badge, PageHeader, Stat , Pagination, pageParam, urlWith, StanceBadge, STANCE_META } from '@/components/ui';
import { AskWarsay } from '@/components/chat/ask-warsay';
import { effectiveStance, MIN_POSTS, STANCES, STANCE_WINDOW_DAYS, type StanceCounts } from '@/lib/actor-stance';
import type { Entity, Source } from '@/generated/prisma/client';
import { canFollow } from '@/lib/follow';
import { SubmitButton } from '@/components/submit-button';
import { Compass, Radar } from 'lucide-react';
import { requireAuth, hasRole } from '@/lib/require-auth';
import { duplicatePairs, MERGE_UNDO_DAYS } from '@/lib/entities';
import { Ago } from '@/components/when';
import { ENTITY_STATUS } from '@/lib/entity-labels';
import { GraphOnDemand } from '@/components/graph/graph-on-demand';

export default async function EntityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; page?: string; conflict?: string; name?: string; merged?: string; saved?: string; created?: string; find?: string; unmerged?: string; followed?: string; msg?: string }> }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireAuth()]);
  const e = await prisma.entity.findUnique({ where: { id }, include: { accounts: true, attributes: { orderBy: { capturedAt: 'desc' } }, sources: { orderBy: { name: 'asc' }, include: { _count: { select: { items: true } } } } } });
  if (!e) notFound();
  const editor = hasRole(user.role, 'EDITOR');
  const [dupes, conflict, found, merges] = await Promise.all([
    editor && e.status !== 'DISMISSED' ? duplicatePairs(id) : Promise.resolve([]),
    sp.conflict ? prisma.entity.findUnique({ where: { id: sp.conflict }, select: { id: true, displayName: true, status: true } }) : null,
    editor && sp.find?.trim() ? prisma.entity.findMany({ where: { id: { not: id }, status: { not: 'DISMISSED' }, displayName: { contains: sp.find.trim(), mode: 'insensitive' } }, select: { id: true, displayName: true, kind: true, status: true, _count: { select: { items: true } } }, take: 10 }) : Promise.resolve([]),
    // Merges into this actor that can still be undone.
    editor ? prisma.entityMerge.findMany({ where: { targetId: id, undoneAt: null, createdAt: { gte: new Date(Date.now() - MERGE_UNDO_DAYS * 86_400_000) } }, orderBy: { createdAt: 'desc' }, select: { id: true, sourceName: true, itemIds: true, createdAt: true } }) : Promise.resolve([]),
  ]);
  const otherNames = e.aliases.filter((a) => a !== e.displayName.trim().replace(/\s+/g, ' ').toLowerCase());
  const items = await prisma.item.findMany({ where: { entityId: id }, include: { source: { select: { name: true } } }, orderBy: { occurredAt: 'desc' }, take: 1000 });
  const n = (a: string) => items.filter((i) => (i.finalAction ?? i.action) === a).length;
  const stories = [...new Set(items.map((i) => i.storyKey).filter(Boolean))] as string[];
  return (
    <>
      <PageHeader crumbs={[{ label: 'Actors', href: '/entities' }, { label: e.displayName }]} title={e.displayName} subtitle={`${e.kind.toLowerCase()}${e.statedAffiliation ? ` · ${e.statedAffiliation}` : ''}`}>
        <StanceBadge s={effectiveStance(e)} />
        <Badge cls={ENTITY_STATUS[e.status].cls}>{ENTITY_STATUS[e.status].label}</Badge>
        <AskWarsay kind="actor" id={e.id} label={e.displayName} />
        {n('FLAG') > 0 && <a className="btn" href={`/api/entities/${e.id}/packet`}>Flag packet ↓</a>}
        {editor && (
          <form action={setEntityStatus} className="flex gap-1">
            <input type="hidden" name="id" value={e.id} />
            {e.status === 'PROPOSED' && <button className="btn btn-primary" name="status" value="CONFIRMED" title="This is a real author or publisher to keep in the registry">Confirm</button>}
            {e.status !== 'DISMISSED' && <button className="btn" name="status" value="DISMISSED" title="Remove from Actors: an extraction mistake (a site name, a placeholder, a quoted name). Its posts are unlinked, and this name or account is not proposed again.">Remove</button>}
            {e.status === 'DISMISSED' && <button className="btn" name="status" value="PROPOSED" title="Make it a proposal again">Restore</button>}
          </form>
        )}
      </PageHeader>
      {sp.saved && <Toast>{sp.saved === 'unfollowed' ? 'No longer following: its sources are turned off and kept, so following again resumes them.' : 'Saved.'}</Toast>}
      {sp.followed != null && <Toast variant={Number(sp.followed) ? 'success' : 'error'}>{`${Number(sp.followed) ? `Following on ${sp.followed} account${sp.followed === '1' ? '' : 's'}: new posts arrive within minutes.` : 'Nothing new to follow.'}${sp.msg ? ` ${sp.msg}` : ''}`}</Toast>}
      {sp.created != null && <Toast>{`Actor added.${Number(sp.created) ? ` ${sp.created} post${sp.created === '1' ? '' : 's'} already collected from them ${sp.created === '1' ? 'is' : 'are'} attached.` : ''}`}</Toast>}
      {sp.error === 'reason' && <Toast variant="error">Say briefly why, so others can see what the stance rests on. Nothing was saved.</Toast>}
      {sp.error === 'unmerge' && <Toast variant="error">That merge can no longer be undone: it was already undone, is older than {MERGE_UNDO_DAYS} days, or the actor it went into was merged again.</Toast>}
      {sp.unmerged && <Toast>Merge undone: this actor is back with its posts, accounts and names, and is kept apart from the one it was merged into.</Toast>}
      {sp.merged && <Toast>{`“${sp.merged}” was merged into ${e.displayName}. Its posts, accounts and names are here now.`}</Toast>}
      {e.status === 'DISMISSED' && <p className="mb-4 rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">Removed: its posts were unlinked, and posts under these names or accounts are not attributed to anyone. Restore it if that was a mistake.</p>}
      {conflict && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <span className="flex-1">Nothing was saved: <Link className="font-medium underline" href={`/entities/${conflict.id}`}>{conflict.displayName}</Link> already goes by “{sp.name}”{conflict.status === 'DISMISSED' ? ' (removed)' : ''}. If they are the same, merge this one into it.</span>
          {conflict.status !== 'DISMISSED' && (
            <form action={mergeEntity}><input type="hidden" name="sourceId" value={e.id} /><input type="hidden" name="targetId" value={conflict.id} /><button className="btn btn-primary h-8"><GitMerge className="h-4 w-4" />Merge into {conflict.displayName}</button></form>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Items" value={items.length} /><Stat label="Rebut" value={n('REBUT')} tone="text-amber-600" /><Stat label="Flag" value={n('FLAG')} tone="text-red-600" /><Stat label="Amplify" value={n('AMPLIFY')} tone="text-emerald-600" />
      </div>
      <GraphOnDemand title="Connections" focus={{ focusEntityId: e.id }} />
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2">
          <ul className="space-y-3">{items.slice((pageParam(sp.page) - 1) * 15, pageParam(sp.page) * 15).map((it) => <ItemRow key={it.id} it={it} />)}</ul>
          <Pagination page={pageParam(sp.page)} pageSize={15} total={items.length} href={(p) => urlWith(`/entities/${id}`, { page: p })} />
        </section>
        <aside className="space-y-4">
          <FollowPanel e={e} editor={editor} admin={hasRole(user.role, 'ADMIN')} />
          <StancePanel e={e} editor={editor} by={e.stanceById ? await prisma.user.findUnique({ where: { id: e.stanceById }, select: { name: true, email: true } }) : null} />
          {merges.length > 0 && (
            <div className="panel space-y-2 p-4">
              <h2 className="flex items-center gap-2 font-semibold"><GitMerge className="h-4 w-4" />Merged into this actor</h2>
              <p className="muted text-xs">A merge can be undone for {MERGE_UNDO_DAYS} days: the actor comes back with its posts, accounts and names.</p>
              <ul className="divide-y divide-border text-sm">
                {merges.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0"><span className="font-medium">{m.sourceName}</span><span className="muted block text-xs">{m.itemIds.length} post{m.itemIds.length === 1 ? '' : 's'} · <Ago date={m.createdAt} /></span></span>
                    <form action={undoEntityMerge}>
                      <input type="hidden" name="mergeId" value={m.id} />
                      <input type="hidden" name="targetId" value={e.id} />
                      <button className="btn h-8 shrink-0 text-xs" title={`Bring “${m.sourceName}” back as its own actor`}><Undo2 className="h-3.5 w-3.5" />Undo merge</button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {editor ? (
            <form action={updateEntity} className="panel space-y-2 p-4">
              <h2 className="font-semibold">Edit</h2>
              <p className="muted text-xs">Only what the actor publicly states about itself. A new name keeps the old one as an alias, so later posts under it still land here.</p>
              <input type="hidden" name="id" value={e.id} />
              <label className="label block">Name<input className="input mt-1" name="displayName" required minLength={2} defaultValue={e.displayName} /></label>
              <label className="label block">Kind<select className="input mt-1" name="kind" defaultValue={e.kind}>{['PERSON', 'ORGANIZATION', 'OUTLET', 'ACCOUNT'].map((k) => <option key={k} value={k}>{k.toLowerCase()}</option>)}</select></label>
              <label className="label block">Also known as<textarea className="input mt-1" name="aliases" rows={2} placeholder="One per line: other spellings, the name in Tigrinya or Amharic…" defaultValue={otherNames.join('\n')} /></label>
              <label className="label block">Stated affiliation<input className="input mt-1" name="statedAffiliation" defaultValue={e.statedAffiliation ?? ''} /></label>
              <label className="label block">Public bio<textarea className="input mt-1" name="publicBio" rows={3} defaultValue={e.publicBio ?? ''} /></label>
              {sp.error === 'name' && <p className="text-xs text-red-600">The name needs at least two characters.</p>}
              <button className="btn btn-primary">Save</button>
            </form>
          ) : (
            <div className="panel space-y-1 p-4 text-sm">
              <h2 className="font-semibold">Public profile</h2>
              {otherNames.length > 0 && <p><span className="muted">Also known as:</span> {otherNames.join(', ')}</p>}
              {e.publicBio && <p>{e.publicBio}</p>}
            </div>
          )}
          {editor && e.status !== 'DISMISSED' && (
            <div className="panel space-y-3 p-4 text-sm">
              <h2 className="flex items-center gap-1.5 font-semibold"><GitMerge className="h-4 w-4" />Merge</h2>
              {dupes.length > 0 && (
                <ul className="space-y-2">
                  {dupes.map(({ a, b, reason }) => {
                    const other = a.id === e.id ? b : a;
                    return (
                      <li key={other.id} className="rounded-md bg-[var(--panel-2)] p-2">
                        <div>Possibly the same as <Link className="font-medium underline" href={`/entities/${other.id}`}>{other.displayName}</Link> <span className="muted text-xs">({reason}; {other.items} post{other.items === 1 ? '' : 's'})</span></div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          <form action={mergeEntity}><input type="hidden" name="sourceId" value={other.id} /><input type="hidden" name="targetId" value={e.id} /><button className="btn h-7 text-xs" title={`Keep ${e.displayName}`}>Merge it into this one</button></form>
                          <form action={mergeEntity}><input type="hidden" name="sourceId" value={e.id} /><input type="hidden" name="targetId" value={other.id} /><button className="btn btn-ghost h-7 text-xs" title={`Keep ${other.displayName}`}>Merge this into it</button></form>
                          <form action={markNotSameEntity}><input type="hidden" name="a" value={e.id} /><input type="hidden" name="b" value={other.id} /><button className="btn btn-ghost h-7 text-xs">Not the same</button></form>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <form action={`/entities/${e.id}`} className="flex gap-2">
                <input className="input h-9" name="find" placeholder="Find another actor to merge in…" defaultValue={sp.find ?? ''} />
                <button className="btn h-9">Find</button>
              </form>
              {sp.find && !found.length && <p className="muted text-xs">No other actor by that name.</p>}
              {found.length > 0 && (
                <ul className="space-y-1">
                  {found.map((f) => (
                    <li key={f.id} className="flex items-center gap-2">
                      <Link className="min-w-0 flex-1 truncate underline" href={`/entities/${f.id}`}>{f.displayName}</Link>
                      <span className="muted text-xs">{f.kind.toLowerCase()} · {f._count.items}</span>
                      <form action={mergeEntity}><input type="hidden" name="sourceId" value={f.id} /><input type="hidden" name="targetId" value={e.id} /><button className="btn h-7 text-xs" title={`Its posts, accounts and names move to ${e.displayName}`}>Merge in</button></form>
                    </li>
                  ))}
                </ul>
              )}
              <p className="muted text-xs">Merging moves the other actor's posts, accounts and flags here and keeps its names as aliases. It cannot be undone, but every merge is in the audit log.</p>
            </div>
          )}
          <div className="panel p-4 text-sm">
            <h2 className="font-semibold">Accounts</h2>
            <ul className="mt-2 space-y-1">{e.accounts.map((a) => <li key={a.id}>{a.platform}: <span className="font-medium">{a.handle}</span>{a.linkSourceUrl && <> · <a className="underline" href={a.linkSourceUrl} target="_blank" rel="noopener noreferrer">self-published link</a></>}</li>)}</ul>
            <form action={linkAccount} className="mt-3 space-y-2">
              <input type="hidden" name="entityId" value={e.id} />
              <div className="flex gap-2"><input className="input" name="platform" placeholder="platform (x, youtube…)" /><input className="input" name="handle" placeholder="handle" /></div>
              <input className="input" name="linkSourceUrl" placeholder="URL where they publish this link (e.g. their bio)" />
              {sp.error === 'link' && <p className="text-xs text-red-600">Platform, handle and the self-published link URL are required.</p>}
              <button className="btn">Link account</button>
            </form>
          </div>
          {stories.length > 0 && (
            <div className="panel p-4 text-sm"><h2 className="font-semibold">Narratives</h2><ul className="mt-2 space-y-1">{stories.map((s) => <li key={s}><a className="underline" href={`/feed?story=${s}`}><code>{s}</code></a></li>)}</ul></div>
          )}
          {e.attributes.length > 0 && (
            <div className="panel p-4 text-sm"><h2 className="font-semibold">Provenance</h2><ul className="mt-2 space-y-1">{e.attributes.map((a) => <li key={a.id}>{a.field}: {a.value} · <a className="underline" href={a.sourceUrl} target="_blank" rel="noopener noreferrer">source</a></li>)}</ul></div>
          )}
        </aside>
      </div>
    </>
  );
}

const BAR: Record<string, string> = { HOSTILE: 'bg-rose-500', CRITICAL: 'bg-orange-400', NEUTRAL: 'bg-zinc-400', SUPPORTIVE: 'bg-emerald-500' };

/**
 * Stance toward Eritrea (E162): what its own posts of the last 90 days show, and an editor's
 * label if one was set. Both stay visible, so a label that no longer matches the posts shows.
 */
function StancePanel({ e, editor, by }: { e: Entity; editor: boolean; by: { name: string | null; email: string } | null }) {
  const counts = (e.postStanceCounts ?? {}) as StanceCounts;
  const total = STANCES.reduce((a, s) => a + (counts[s] ?? 0), 0);
  const fromPosts = e.postStance ? STANCE_META[e.postStance].label : null;
  return (
    <div className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Compass className="h-4 w-4" />Stance toward Eritrea</h2>
      {e.stance ? (
        <p className="text-sm"><StanceBadge s={e.stance} /> <span className="muted">set by {by?.name ?? by?.email ?? 'an editor'}:</span> {e.stanceReason}</p>
      ) : !fromPosts ? (
        <p className="muted text-sm">Not enough posts to tell: {total} of the {MIN_POSTS} relevant posts from the last {STANCE_WINDOW_DAYS} days needed.</p>
      ) : null}
      {total > 0 && (
        <div>
          <p className="mb-1 text-xs text-muted-foreground">{e.stance ? 'Its posts' : 'From its posts'}: {fromPosts ? <span className="font-medium text-foreground">{fromPosts}</span> : 'no label yet'} · {total} relevant post{total === 1 ? '' : 's'}, last {STANCE_WINDOW_DAYS} days</p>
          <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={STANCES.map((s) => `${counts[s] ?? 0} ${STANCE_META[s].label}`).join(', ')}>
            {STANCES.map((s) => counts[s] ? <span key={s} className={BAR[s]} style={{ width: `${(100 * counts[s]!) / total}%` }} title={`${counts[s]} ${STANCE_META[s].label}`} /> : null)}
          </div>
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">{STANCES.filter((s) => counts[s]).map((s) => <span key={s} className="inline-flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${BAR[s]}`} />{counts[s]} {STANCE_META[s].label}</span>)}</p>
        </div>
      )}
      <p className="muted text-xs">Describes what it posts about Eritrea, not who it is. Criticism of policies is critical, never hostile.</p>
      {editor && (
        <form action={setEntityStance} className="space-y-2 border-t border-border pt-3">
          <input type="hidden" name="id" value={e.id} />
          <label className="label block">Set by hand
            <select className="input mt-1" name="stance" defaultValue={e.stance ?? ''}>
              <option value="">Infer from posts</option>
              {STANCES.map((s) => <option key={s} value={s}>{STANCE_META[s].label[0].toUpperCase() + STANCE_META[s].label.slice(1)}</option>)}
            </select>
          </label>
          <label className="label block">Why<input className="input mt-1" name="reason" maxLength={300} defaultValue={e.stanceReason ?? ''} placeholder="What it rests on, e.g. repeated calls to take Assab by force" /></label>
          <button className="btn h-8 text-sm">Save stance</button>
        </form>
      )}
    </div>
  );
}

/**
 * Follow (E163): sources that collect this actor's own accounts, so its new posts come in even
 * when no search would find them. Editors follow and unfollow; admins can open each source.
 */
function FollowPanel({ e, editor, admin }: { e: Entity & { accounts: { platform: string; handle: string }[]; sources: (Source & { _count: { items: number } })[] }; editor: boolean; admin: boolean }) {
  const followable = e.accounts.filter((a) => canFollow(a.platform));
  const on = e.sources.filter((s) => s.enabled);
  const followed = new Set(on.map((s) => (s.params as { follow?: string } | null)?.follow));
  const more = followable.some((a) => !followed.has(`${a.platform}:${a.handle}`));
  if (!e.sources.length && !(editor && followable.length) && e.status === 'DISMISSED') return null;
  if (!e.sources.length && !editor) return null;
  return (
    <div className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Radar className="h-4 w-4" />Following</h2>
      {e.sources.length > 0 ? (
        <ul className="space-y-1.5 text-sm">
          {e.sources.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2">
              <span className={`min-w-0 truncate ${s.enabled ? '' : 'opacity-50'}`}>{admin ? <Link className="hover:underline" href={`/admin/sources/${s.id}`}>{s.name}</Link> : s.name}</span>
              <span className="muted shrink-0 text-xs">{s.enabled ? (s.consecutiveFailures ? <span className="text-red-600">failing</span> : `${s._count.items} posts`) : 'off'}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted text-sm">{followable.length ? 'Not followed: its posts come in only when a search or feed happens to find them.' : 'Add an X, YouTube, Telegram, TikTok or Facebook account under Edit to follow it.'}</p>
      )}
      {editor && e.status !== 'DISMISSED' && (followable.length > 0 || on.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {more && <form action={followEntity}><input type="hidden" name="id" value={e.id} /><SubmitButton className="btn btn-primary h-8 text-sm" pendingText="Following…"><Radar className="h-4 w-4" />{on.length ? 'Follow the other accounts' : 'Follow'}</SubmitButton></form>}
          {on.length > 0 && <form action={unfollowEntity}><input type="hidden" name="id" value={e.id} /><button className="btn h-8 text-sm">Stop following</button></form>}
        </div>
      )}
      <p className="muted text-xs">Collects only the posts of its own public accounts. Posts that mention Eritrea are triaged like any other.</p>
    </div>
  );
}

