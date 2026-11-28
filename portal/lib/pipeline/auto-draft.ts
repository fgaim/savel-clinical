/**
 * Agents propose the response (E120). When an item lands in a Respond queue, the worker
 * writes the fitting draft without being asked, so a person's job is to check it, not to
 * start it. Which draft, and whether to write one at all, is decided here in code.
 */
import { prisma } from '@/lib/prisma';
import { getSetting } from '@/lib/settings';
import { enqueueDraft } from '@/lib/queue';
import { createLogger } from '@/lib/logger';
import { proposedDraftKind } from '@/lib/pipeline/draft-kind';
import type { DraftKind } from '@/generated/prisma/client';

const log = createLogger('auto-draft');

/** Agent drafts per rolling 24 hours: bounds LLM spend if a source floods the queues. */
export const AUTO_DRAFT_DAILY_CAP = 40;

/** Queue the agent's draft for an item if it needs one and has none. Returns the kind queued. */
export async function proposeDraft(itemId: string): Promise<DraftKind | null> {
  const it = await prisma.item.findUnique({
    where: { id: itemId },
    select: { action: true, finalAction: true, veracity: true, _count: { select: { drafts: true } } },
  });
  if (!it || it._count.drafts > 0) return null;
  const kind = proposedDraftKind(it.finalAction ?? it.action, it.veracity);
  if (!kind) return null;
  if (!(await getSetting<boolean>('llm.enabled')) || !(await getSetting<boolean>('drafts.auto'))) return null;
  const recent = await prisma.draft.count({ where: { createdById: null, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
  if (recent >= AUTO_DRAFT_DAILY_CAP) {
    log.warn({ itemId, recent }, 'agent draft cap reached; item waits for a person to ask');
    return null;
  }
  await enqueueDraft({ itemId, kind, auto: true });
  return kind;
}
