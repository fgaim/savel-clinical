import type { Action, DraftKind, Veracity } from '@/generated/prisma/client';

/**
 * The draft an item needs, or null (E120). A claim that is not yet shown false gets no
 * rebuttal: it needs a fact-check first, and drafting one would invite an unsupported answer.
 */
export function proposedDraftKind(action: Action | null, veracity: Veracity | null): DraftKind | null {
  if (action === 'REBUT') return veracity === 'REFUTED' || veracity === 'MISLEADING' || veracity === 'NOT_A_CLAIM' ? 'SHORT_REPLY' : null;
  if (action === 'FLAG') return 'PLATFORM_REPORT';
  if (action === 'AMPLIFY') return 'SHARE_POST'; // shares accurate content; a reply would 'correct' it
  return null;
}
