import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { sectionLines, commentActivity, sameStory, storyGroups, foldStories } = await import('@/lib/pipeline/brief');
const { briefCounts } = await import('@/lib/report');
const { Citations } = await import('@/lib/citations');

const post = (o: Record<string, unknown>) => ({ id: 'i', url: 'https://x.com/a/status/1', platform: 'x', title: '', oneLiner: null, whyItMatters: null, authorName: null, authorHandle: null, parentUrl: null, harm: 'NONE', veracity: 'REFUTED', source: null, ...o }) as never;

describe('brief list lines', () => {
  it('name the speaker and the post: who on what platform, what it says, why it matters, then the post by its title', () => {
    const md = sectionLines([post({ oneLiner: 'Asserts Assab is Ethiopian', whyItMatters: 'It recasts a settled border as a deed dispute. A second sentence is left out.', authorHandle: '@renaissancedam', title: 'The Asrat Blog on X: " ASSAB IS ETHIOPIAN( PART ..."' })], new Citations());
    expect(md).toBe('- **The Asrat Blog (@renaissancedam) on X**: Asserts Assab is Ethiopian. It recasts a settled border as a deed dispute. Post: [ASSAB IS ETHIOPIAN( PART…](https://x.com/a/status/1)');
  });
  it('prefer the actor erena linked, drop the publisher from article titles, shorten only very long titles', () => {
    const long = 'Ethiopia and Eritrea face a fresh threat of war as border tensions rise along the Badme front and both armies reinforce their positions';
    const md = sectionLines([
      post({ oneLiner: 'Calls for war.', authorName: 'Someone', entity: { displayName: 'Amhara Media Corporation' }, platform: 'facebook', harm: 'INCITEMENT', url: 'https://f/1', title: 'Red Sea is ours' }),
      post({ oneLiner: 'Half true.', veracity: 'MISLEADING', url: 'https://w/2', platform: 'web', authorName: 'The Eastleigh Voice', title: `${long} - The Eastleigh Voice` }),
      post({ oneLiner: 'No title.', url: 'https://x.com/b/status/2' }),
    ], new Citations());
    const [a, b, c] = md.split('\n');
    expect(a).toBe('- **Amhara Media Corporation on Facebook** (incitement): Calls for war. Post: [Red Sea is ours](https://f/1)');
    expect(b).toMatch(/^- \*\*The Eastleigh Voice\*\* \(misleading\): Half true\. Article: \[Ethiopia and Eritrea face a fresh threat of war as border tensions rise along the Badme front and both armies[^\]]*…\]\(https:\/\/w\/2\)$/);
    expect(b.length).toBeLessThan(220);
    expect(c).toBe('- **A post on X**: No title. [Original post](https://x.com/b/status/2)');
    const reg = sectionLines([post({ oneLiner: 'Asserts it.', authorHandle: '@renaissancedam', entity: { displayName: '@renaissancedam' }, title: 'The Asrat Blog on X: "ASSAB"' }), post({ oneLiner: 'Says so.', platform: 'facebook', url: 'https://f/9', title: 'Ethiopia was Offered a Port at Tadjourah. It Wanted More! - Facebook' })], new Citations()).split('\n');
    expect(reg[0]).toMatch(/^- \*\*The Asrat Blog \(@renaissancedam\) on X\*\*/);
    expect(reg[1]).toMatch(/Post: \[Ethiopia was Offered a Port at Tadjourah\. It Wanted More!\]/);
    expect(sectionLines([post({ oneLiner: 'x', url: 'https://w/3', platform: 'web', title: "'ጉዳይ ወደብ ዓሰብ የብሉን` - *ሰነተራት* [ኣመሪካ]" })], new Citations())).toContain("Article: ['ጉዳይ ወደብ ዓሰብ የብሉን - ሰነተራት ኣመሪካ](https://w/3)");
  });
  it('group comments under the video they were left on, and count every comment', () => {
    const v = 'https://youtube.com/watch?v=A';
    const c = (n: number) => post({ platform: 'youtube', parentUrl: v, url: `${v}&lc=${n}`, title: "Comment on: 'Assab is off the Table' | Firstpost Africa", oneLiner: `Comment ${n}.`, authorHandle: `@u${n}` });
    const md = sectionLines([c(1), post({ oneLiner: 'Other.', url: 'https://o' }), c(2)], new Citations());
    expect(md).toBe(`- 2 comments under ['Assab is off the Table' | Firstpost Africa](${v}) on YouTube:\n  - **@u1**: Comment 1. [Original comment](${v}&lc=1)\n  - **@u2**: Comment 2. [Original comment](${v}&lc=2)\n- **A post on X**: Other. [Original post](https://o)`);
    expect(briefCounts(`## Rebut: False or misleading claims to push back\n\n${md}`).rebut).toBe(3);
  });
});

describe('comment threads in a brief', () => {
  const v = 'https://youtube.com/watch?v=A';
  const c = (o: Record<string, unknown>) => ({ parentUrl: v, title: "Comment on: 'Assab is off the Table' | Firstpost Africa", platform: 'youtube', action: 'REBUT', finalAction: null, harm: 'NONE', veracity: 'REFUTED', stance: 'HOSTILE', ...o }) as never;
  it('describe the thread as a fact about the post, not the comments one by one', () => {
    const t = commentActivity([c({}), c({}), c({ action: 'FLAG', harm: 'INCITEMENT', veracity: 'NOT_A_CLAIM' }), c({ action: 'NO_ACTION', stance: 'SUPPORTIVE', veracity: 'SUPPORTED' })], []);
    expect(t).toEqual([expect.objectContaining({ url: v, title: "'Assab is off the Table' | Firstpost Africa", where: 'YouTube', sentence: '3 comments that need attention: 2 with false or misleading claims, 1 inciting violence or dehumanising; 1 defended Eritrea.' })]);
  });
  it('leave out quiet threads', () => {
    expect(commentActivity([c({}), c({})], [])).toEqual([]);
  });
});

describe('summary length check', () => {
  it('counts words, not link targets or punctuation', async () => {
    const { wordCount, SUMMARY_MIN_WORDS } = await import('@/lib/pipeline/brief');
    expect(wordCount('Ethiopia [claimed Assab](https://example.com/a/very/long/url) again — twice.')).toBe(5);
    expect(wordCount('')).toBe(0);
    expect(SUMMARY_MIN_WORDS).toBeGreaterThan(20);
  });

  it('fold one event carried by many outlets into one line that links the others', () => {
    expect(sameStory('egypt-sudan-eritrea-trilateral', 'egypt-sudan-eritrea-trilateral-aswan')).toBe(true);
    expect(sameStory('aswan-trilateral-eritrea-sovereignty', 'egypt-sudan-eritrea-trilateral-aswan')).toBe(true);
    expect(sameStory('ethiopia-eritrea-war-tensions', 'ethiopia-eritrea-war-risk-2026')).toBe(true);
    expect(sameStory('ethiopia-red-sea-access-rhetoric', 'assab-historical-claim')).toBe(false);
    expect(sameStory('us-eritrea-engagement-skepticism', 'eritrea-fm-aswan-forum-statement')).toBe(false);
    expect(storyGroups(['egypt-sudan-eritrea-trilateral', 'aswan-trilateral-eritrea-sovereignty', 'egypt-sudan-eritrea-trilateral-aswan', 'badme-border-clashes']).map((g) => g.length).sort()).toEqual([1, 3]);

    const n = (id: string, storyKey: string | null, authorName: string) => post({ id, storyKey, authorName, platform: 'web', url: `https://w/${id}`, oneLiner: `Report ${id}.`, veracity: 'ACCURATE' });
    const rows = [n('a', 'egypt-sudan-eritrea-trilateral-aswan', 'Masrawy'), n('b', 'badme-border-clashes', 'Borkena'), n('c', 'aswan-trilateral-eritrea-sovereignty', 'Egypt Today'), n('d', 'egypt-sudan-eritrea-trilateral', 'Al Jazeera'), n('e', null, 'Other')];
    const { rows: lead, also } = foldStories(rows);
    expect(lead.map((r: { id: string }) => r.id)).toEqual(['a', 'b', 'e']);
    const md = sectionLines(lead, new Citations(), also);
    expect(md.split('\n')[0]).toBe('- **Masrawy**: Report a. [Original article](https://w/a) Also reported by [Egypt Today](https://w/c) and [Al Jazeera](https://w/d).');
    expect(briefCounts(`## Amplify: Accurate reports worth spreading\n\n${md}`).amplify).toBe(3);
  });
});
