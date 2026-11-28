import { describe, expect, it } from 'vitest';
import { nextStep } from '@/lib/next-step';
import { proposedDraftKind } from '@/lib/pipeline/draft-kind';

const base = { status: 'TRIAGED', action: 'REBUT', finalAction: null, veracity: 'REFUTED', reviewStatus: 'PENDING', drafts: [] } as const;

describe('proposedDraftKind', () => {
  it('drafts a reply only for claims shown false or misleading', () => {
    expect(proposedDraftKind('REBUT', 'REFUTED')).toBe('SHORT_REPLY');
    expect(proposedDraftKind('REBUT', 'MISLEADING')).toBe('SHORT_REPLY');
    expect(proposedDraftKind('REBUT', 'UNVERIFIED')).toBeNull();
    expect(proposedDraftKind('FLAG', 'NOT_A_CLAIM')).toBe('PLATFORM_REPORT');
    expect(proposedDraftKind('AMPLIFY', 'SUPPORTED')).toBe('SHARE_POST');
    expect(proposedDraftKind('NO_ACTION', 'REFUTED')).toBeNull();
  });
});

describe('nextStep', () => {
  it('waits for the agent draft, then asks for a check, then for posting', () => {
    expect(nextStep({ ...base }, { autoDraft: true }).tone).toBe('wait');
    expect(nextStep({ ...base }, { autoDraft: false }).title).toBe('Ask for a draft');
    expect(nextStep({ ...base, drafts: [{ status: 'DRAFT' }] }, { autoDraft: true }).title).toMatch(/Check the agent/);
    expect(nextStep({ ...base, drafts: [{ status: 'APPROVED' }] }, { autoDraft: true }).title).toBe('Post the approved draft');
    expect(nextStep({ ...base, drafts: [{ status: 'USED' }] }, { autoDraft: true }).title).toBe('Post the approved draft');
  });
  it('sends unverified rebuts to a fact-check and flags to a report', () => {
    expect(nextStep({ ...base, veracity: 'UNVERIFIED' }, { autoDraft: true }).title).toBe('Check the facts first');
    expect(nextStep({ ...base, action: 'FLAG', drafts: [{ status: 'APPROVED' }] }, { autoDraft: true }).title).toBe('Submit the report');
  });
  it('walks an unverified claim through the agent fact-check', () => {
    const u = { ...base, veracity: 'UNVERIFIED' } as const;
    expect(nextStep(u, { autoDraft: true, autoFactCheck: true }).title).toBe('The agent is checking the facts');
    expect(nextStep({ ...u, factChecks: [{ status: 'PROPOSED' }] }, { autoDraft: true, autoFactCheck: true }).title).toMatch(/Review the agent/);
    expect(nextStep({ ...u, factChecks: [{ status: 'REJECTED' }] }, { autoDraft: true, autoFactCheck: true }).title).toBe('Check the facts first');
  });
  it('keeps an item open after responses until an editor closes it', () => {
    expect(nextStep({ ...base, drafts: [{ status: 'USED' }], responses: 2 }, { autoDraft: true })).toMatchObject({ tone: 'act', title: 'Add your voice' });
    expect(nextStep({ ...base, action: 'FLAG', responses: 1 }, { autoDraft: true }).title).toBe('Report it too');
    expect(nextStep({ ...base, responses: 2, closedAt: new Date() }, { autoDraft: true })).toMatchObject({ tone: 'done', title: 'Handled' });
    expect(nextStep({ ...base, finalAction: 'NO_ACTION', reviewStatus: 'REJECTED', closedAt: new Date() }, { autoDraft: true }).title).toBe('Ignored');
  });
  it('ignores discarded drafts and follows the editor’s decision', () => {
    expect(nextStep({ ...base, drafts: [{ status: 'DISCARDED' }] }, { autoDraft: true }).tone).toBe('wait');
    expect(nextStep({ ...base, finalAction: 'NO_ACTION', reviewStatus: 'REJECTED' }, { autoDraft: true }).title).toBe('Nothing to do');
  });
});
