import type { Action, Prisma } from '@/generated/prisma/client';

/**
 * The call-for-action lists (Rebut, Flag, Amplify). An item is in a list by its effective
 * action (a person's decision, else the AI's) and stays open while it is not closed and still
 * within the response window. Responses do not take it out: several members may answer one
 * item. An editor closes it: with no responses that means "ignore" (it becomes No action),
 * with responses it means "handled enough".
 * One definition for the queue pages, the sidebar badges and the dashboard, so they agree.
 */
/** check: what the agent checked and could not settle (a person's call). checking: not yet checked by the agent. */
export type QueueView = 'todo' | 'check' | 'checking' | 'closed';

/** Days an item stays open for responses after it was said (Item.occurredAt). */
export const RESPONSE_WINDOW_DAYS = 14;

// Only an unverified claim needs checking. Rhetoric ("not a claim": opinion, threats, a statement on
// record) has nothing to check and is answered as it stands, with the claims shown false (E201).
const NEEDS_CHECK = ['UNVERIFIED'] as const;
const SHOWN_FALSE = ['REFUTED', 'MISLEADING', 'NOT_A_CLAIM'] as const;
const RESPOND = ['REBUT', 'FLAG', 'AMPLIFY'] as const;

export function inQueue(action: Action): Prisma.ItemWhereInput {
  return { status: 'TRIAGED', OR: [{ finalAction: action }, { finalAction: null, action }] };
}

function windowStart(): Date {
  return new Date(Date.now() - RESPONSE_WINDOW_DAYS * 86_400_000);
}

/** Open for responses: not closed, inside the window. */
export function isOpen(): Prisma.ItemWhereInput {
  return { closedAt: null, occurredAt: { gte: windowStart() } };
}

export function queueWhere(action: Action, view: QueueView): Prisma.ItemWhereInput {
  if (view === 'closed') {
    // Closed or past the window. An ignored item became No action but is still listed under
    // the queue the AI put it in, so the team can see what was ignored and reopen it.
    return {
      status: 'TRIAGED',
      OR: [
        { AND: [inQueue(action), { OR: [{ closedAt: { not: null } }, { occurredAt: { lt: windowStart() } }] }] },
        { action, finalAction: 'NO_ACTION', closedAt: { not: null } },
      ],
    };
  }
  const open: Prisma.ItemWhereInput[] = [inQueue(action), isOpen()];
  if (action === 'REBUT') open.push({ veracity: { in: view === 'todo' ? [...SHOWN_FALSE] : [...NEEDS_CHECK] } });
  // An unverified claim is a person's to check only once the agent tried and could not settle it (E205).
  if (action === 'REBUT' && view === 'check') open.push({ factChecks: { some: {} } });
  if (action === 'REBUT' && view === 'checking') open.push({ factChecks: { none: {} } });
  return { AND: open };
}

/** Open items nobody has responded to yet: the sidebar badges and dashboard tiles. */
export function waitingWhere(action: Action): Prisma.ItemWhereInput {
  return { AND: [queueWhere(action, 'todo'), { responses: { none: {} } }] };
}

/** Unhandled first, then the ones editors agree on most, then the AI's score. */
export const QUEUE_ORDER: Prisma.ItemOrderByWithRelationInput[] = [{ responses: { _count: 'asc' } }, { votes: { _count: 'desc' } }, { score: 'desc' }];

/** Every open item in any call-for-action list (for "is anyone still working on this?"). */
export function openItem(): Prisma.ItemWhereInput {
  return {
    status: 'TRIAGED',
    ...isOpen(),
    OR: [{ finalAction: { in: [...RESPOND] } }, { finalAction: null, action: { in: [...RESPOND] } }],
  };
}
