/**
 * The one thing a person should do next on an item (E120). Decided in code from the item's
 * state, so it is the same for everyone and never depends on a prompt.
 */
import type { Action, DraftStatus, FactCheckStatus, ItemStatus, ReviewStatus, Veracity } from '@/generated/prisma/client';
import { proposedDraftKind } from '@/lib/pipeline/draft-kind';

export type StepTone = 'act' | 'wait' | 'done';
export type NextStep = { tone: StepTone; title: string; detail: string };

type ItemState = {
  status: ItemStatus;
  action: Action | null;
  finalAction: Action | null;
  veracity: Veracity | null;
  reviewStatus: ReviewStatus;
  drafts: readonly { status: DraftStatus }[];
  factChecks?: readonly { status: FactCheckStatus }[];
  closedAt?: Date | null;
  responses?: number;
};

export function nextStep(it: ItemState, opts: { autoDraft: boolean; autoFactCheck?: boolean }): NextStep {
  if (it.status === 'NEW') return { tone: 'wait', title: 'The agent is reading this item', detail: 'It is assessed within a few minutes of collection.' };
  if (it.status === 'FAILED') return { tone: 'act', title: 'The assessment failed', detail: 'Re-run triage from the Review panel.' };
  const action = it.finalAction ?? it.action;
  const responses = it.responses ?? 0;
  if (it.closedAt) {
    return action === 'NO_ACTION' || !action
      ? { tone: 'done', title: 'Ignored', detail: 'An editor closed it without a response. It stays in the Live Feed as No action.' }
      : { tone: 'done', title: 'Handled', detail: `Closed after ${responses} ${responses === 1 ? 'response' : 'responses'} from the team.` };
  }
  if (action === 'NO_ACTION' || !action) {
    return it.reviewStatus === 'PENDING'
      ? { tone: 'act', title: 'Confirm there is nothing to do', detail: 'The agent found no response needed.' }
      : { tone: 'done', title: 'Nothing to do', detail: 'No response is needed for this item.' };
  }
  const live = it.drafts.filter((d) => d.status !== 'DISCARDED');
  if (responses) {
    const n = `${responses} ${responses === 1 ? 'member has' : 'members have'} ${action === 'FLAG' ? 'reported it' : 'responded'}`;
    return { tone: 'act', title: action === 'FLAG' ? 'Report it too' : 'Add your voice', detail: `${n}. More can help; an editor closes it once it is handled enough.` };
  }
  if (live.some((d) => d.status === 'APPROVED' || d.status === 'USED')) {
    return action === 'FLAG'
      ? { tone: 'act', title: 'Submit the report', detail: 'Download the evidence packet, report the post to the platform, then record it on the draft.' }
      : { tone: 'act', title: action === 'AMPLIFY' ? 'Share it' : 'Post the approved draft', detail: action === 'AMPLIFY' ? 'Copy the approved post, share it, then record it on the draft.' : 'Copy it, post it where the claim was made, then record it on the draft.' };
  }
  if (live.length) return { tone: 'act', title: 'Check the agent’s draft', detail: 'Read it against the evidence, edit what needs it, then approve it.' };
  if (action === 'REBUT' && !proposedDraftKind(action, it.veracity)) {
    const checks = it.factChecks ?? [];
    if (checks.some((f) => f.status === 'PROPOSED')) return { tone: 'act', title: 'Review the agent’s fact-check', detail: 'Read its verdict and sources below. Accept it to set the verdict, or reject it.' };
    if (it.veracity === 'UNVERIFIED' && opts.autoFactCheck && !checks.length) return { tone: 'wait', title: 'The agent is checking the facts', detail: 'It searches the knowledge base and current sources, then proposes a verdict for an editor.' };
    return { tone: 'act', title: 'Check the facts first', detail: 'The claim is not yet shown false. Ask the agent to check it again, add a source to the Knowledge base, or note what you find.' };
  }
  return opts.autoDraft
    ? { tone: 'wait', title: 'The agent is writing a draft', detail: 'It appears here within a few minutes. If none does, ask for one below.' }
    : { tone: 'act', title: 'Ask for a draft', detail: 'Pick the kind of draft below.' };
}
