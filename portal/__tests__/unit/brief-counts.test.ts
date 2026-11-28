import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { briefCounts } = await import('@/lib/report');

const md = `# Daily brief

## Editor's brief

- **[Not counted](https://a)**: the editor's own bullets

## Rebut: false or misleading claims

_The 2 highest-priority of 5 posts. The rest are in erena._

- **[One](https://1)**: x _(X)_
- **[Two](https://2)**: y _(X)_

## Flag: abuse and incitement to report

- **[Three](https://3)**: z _(X)_

## Needs fact-check: not yet shown true or false

- **[Four](https://4)**: w _(X)_
`;

describe('brief numbers', () => {
  it('count the posts the brief lists, section by section', () => {
    expect(briefCounts(md)).toEqual({ rebut: 2, flag: 1, amplify: 0, check: 1 });
  });
  it('count the statement headings briefs use now', () => {
    const now = '## Rebut: False or misleading claims to push back\n\n- **[A](https://a)**: a\n\n## Flag: Abusive posts that should be reported\n\n- **[B](https://b)**: b\n\n## Amplify: Accurate reports worth spreading\n\n- **[C](https://c)**: c\n- **[D](https://d)**: d\n\n## Check: Claims that need fact checking\n\n- **[E](https://e)**: e\n\n## These stories are spreading across several sources\n\n- **Not a post**: 3 sources';
    expect(briefCounts(now)).toEqual({ rebut: 1, flag: 1, amplify: 2, check: 1 });
  });
  it('still count briefs written with the statement headings of v0.1.28', () => {
    expect(briefCounts('## These false or misleading claims need an answer\n\n- [A](https://a) — X\n\n## These claims still need checking\n\n- [B](https://b) — X')).toEqual({ rebut: 1, flag: 0, amplify: 0, check: 1 });
  });
  it('read the headings early briefs used', () => {
    expect(briefCounts('## Push: good\n\n- **[A](https://a)**: a\n\n## Report: bad\n\n- **[B](https://b)**: b\n- **[C](https://c)**: c')).toEqual({ rebut: 0, flag: 2, amplify: 1, check: 0 });
  });
});

describe('the "based on" line', () => {
  it('is found as written and as the editor saves it, edits included', async () => {
    const { BASIS_LINE } = await import('@/lib/report');
    expect('x\n_Based on 58 relevant posts and 81 comments on them._\ny'.match(BASIS_LINE)?.[1]).toBe('Based on 58 relevant posts and 81 comments on them.');
    expect('*Based on 300 relevant posts; 182 need response from community.*'.match(BASIS_LINE)?.[1]).toBe('Based on 300 relevant posts; 182 need response from community.');
    expect('*Based on the week, as the editor put it.*'.match(BASIS_LINE)?.[1]).toBe('Based on the week, as the editor put it.');
    expect('_The 12 highest-priority of 25 posts._'.match(BASIS_LINE)).toBeNull();
  });
});
