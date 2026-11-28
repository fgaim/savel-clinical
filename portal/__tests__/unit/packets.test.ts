import { describe, expect, it } from 'vitest';
import { buildPacket } from '@/lib/packets';

const item = {
  id: 'abc', url: 'https://x.com/a/status/1', platform: 'x', title: 'Post', text: 'We will take Assab by force.', authorName: null, authorHandle: '@a',
  publishedAt: new Date('2026-11-01T10:00:00Z'), collectedAt: new Date('2026-11-01T11:00:00Z'), harm: 'INCITEMENT', veracity: 'NOT_A_CLAIM', target: 'ERITREA_TARGETED',
  oneLiner: 'Calls for seizing Assab.', claims: [], snapshotSha256: 'deadbeef', snapshotAt: new Date('2026-11-01T11:05:00Z'), archiveUrl: null, reviewNote: null,
} as const;

describe('buildPacket', () => {
  it('includes the URL, verbatim excerpt, policy, hash and report destination', () => {
    const md = buildPacket('Evidence packet', [{ ...item, claims: [], drafts: [] }], 'http://localhost:3100');
    expect(md).toContain('https://x.com/a/status/1');
    expect(md).toContain('> We will take Assab by force.');
    expect(md).toContain('X Violent Speech policy');
    expect(md).toContain('`deadbeef`');
    expect(md).toContain('https://help.x.com/forms/abusiveuser');
    expect(md).toContain('http://localhost:3100/items/abc');
  });
});
