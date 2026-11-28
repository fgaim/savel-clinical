/**
 * The actions Warsay proposes, carried out when the member confirms (E191). Each is the same thing
 * the member could do on the post's page, with the same audit entry, so the two-person rule and
 * review apply as usual: a saved draft still waits for an editor.
 */
import type { DraftKind, Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { Citations } from '@/lib/citations';
import { notify, itemFollowers } from '@/lib/notify';
import { enqueueDraftVerify } from '@/lib/queue';
import { score } from '@/lib/pipeline/score';
import { proposeFactCheck } from '@/lib/pipeline/fact-check';
import type { Caller, Proposal } from '@/lib/warsay/tools';

export async function confirmProposal(user: Caller, messageId: string, proposalId: string): Promise<{ ok: true; result: string; href: string } | { ok: false; error: string }> {
  const msg = await prisma.chatMessage.findUnique({ where: { id: messageId }, include: { conversation: { select: { id: true, userId: true, refs: true } } } });
  if (!msg || msg.conversation.userId !== user.id) return { ok: false, error: 'Not found.' };
  const proposals = (msg.proposals as Proposal[] | null) ?? [];
  const p = proposals.find((x) => x.id === proposalId);
  if (!p) return { ok: false, error: 'Not found.' };
  if (p.done) return { ok: true, result: p.done.result, href: `/items/${p.postId}` };
  const post = await prisma.item.findUnique({ where: { id: p.postId }, include: { source: { select: { tier: true } }, watchTopic: { select: { tag: true } } } });
  if (!post) return { ok: false, error: 'That post is no longer in erena.' };
  const via = { via: 'warsay', conversation: msg.conversation.id };
  let result: string;
  let href = `/items/${post.id}`;
  switch (p.kind) {
    case 'save_draft': {
      if (!p.draft) return { ok: false, error: 'The draft text is missing.' };
      const cites = Citations.from((msg.conversation.refs as { ref: string; url: string; label: string }[]) ?? []);
      const body = cites.resolve(p.draft.body).markdown;
      const draft = await prisma.draft.create({
        data: { itemId: post.id, kind: p.draft.kind as DraftKind, lang: p.draft.lang, body, model: msg.model ? `${msg.model} (Warsay)` : 'Warsay', instruction: 'Written with Warsay in Chat.', createdById: user.id },
      });
      await enqueueDraftVerify({ draftId: draft.id });
      await audit(user.id, 'draft.warsay', `item:${post.id}`, { draft: draft.id, kind: p.draft.kind, ...via });
      await notify((await itemFollowers(post.id)).filter((id) => id !== user.id), { type: 'DRAFT_READY', actorId: user.id, title: `${user.name ?? 'A member'} saved a draft written with Warsay`, body: (post.oneLiner ?? post.title).slice(0, 200), href });
      result = 'Saved as a draft for review.';
      href = `/items/${post.id}#drafts`;
      break;
    }
    case 'pick_for_brief': {
      const s = score(post, post.source, { pick: 'CONSIDER', watchTag: post.watchTopic?.tag });
      await prisma.item.update({ where: { id: post.id }, data: { pick: post.pick ?? 'CONSIDER', pickedById: user.id, pickedAt: new Date(), score: post.pick ? post.score : s } });
      await audit(user.id, 'item.pick', `item:${post.id}`, { pick: post.pick ?? 'CONSIDER', ...via });
      result = post.pick ? 'Already picked for the brief.' : 'Picked for the brief.';
      break;
    }
    case 'request_fact_check': {
      const queued = await proposeFactCheck(post.id, { force: true });
      await audit(user.id, 'factcheck.request', `item:${post.id}`, { queued, ...via });
      result = queued ? 'Fact-check started: the result appears on the post.' : 'A fact-check is already under way.';
      href = `/items/${post.id}#fact-check`;
      break;
    }
    case 'bookmark': {
      await prisma.itemBookmark.upsert({ where: { itemId_userId: { itemId: post.id, userId: user.id } }, create: { itemId: post.id, userId: user.id }, update: {} });
      await audit(user.id, 'item.bookmark', `item:${post.id}`, via);
      result = 'Bookmarked.';
      break;
    }
  }
  const updated = proposals.map((x) => (x.id === p.id ? { ...x, done: { at: new Date().toISOString(), result } } : x));
  await prisma.chatMessage.update({ where: { id: msg.id }, data: { proposals: updated as unknown as Prisma.InputJsonValue } });
  return { ok: true, result, href };
}
