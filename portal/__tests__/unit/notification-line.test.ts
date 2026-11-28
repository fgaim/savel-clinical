import { describe, expect, it } from 'vitest';
import { notificationLine } from '@/lib/notification-line';

describe('notificationLine', () => {
  it('shows the item and a short verdict tag for fact-checks', () => {
    expect(notificationLine({ type: 'FACT_CHECK_READY', title: 'The agent checked a claim: supported (high confidence)', body: 'Somalia declares neutrality.' }))
      .toEqual({ text: 'Somalia declares neutrality.', tag: 'true', tone: 'info' });
    expect(notificationLine({ type: 'FACT_CHECK_READY', title: 'Ann accepted the fact-check: refuted', body: 'X' }).tag).toBe('false');
    expect(notificationLine({ type: 'FACT_CHECK_READY', title: 'Ann accepted the fact-check: this claim is misleading', body: 'X' })).toEqual({ text: 'X', tag: 'misleading', tone: 'warn' });
  });
  it('keeps the title for mentions (the body is only the excerpt)', () => {
    expect(notificationLine({ type: 'MENTION', title: 'Ann mentioned you on “Assab”', body: 'please look' }).text).toBe('Ann mentioned you on “Assab”');
  });
  it('names the item for drafts when the body has it', () => {
    expect(notificationLine({ type: 'DRAFT_READY', title: 'The agent drafted a response for you to check', body: 'Claim about Assab' }))
      .toEqual({ text: 'Claim about Assab', tag: 'draft to check', tone: 'info' });
  });
});
