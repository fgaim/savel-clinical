import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { briefTeaser } = await import('@/lib/brief-teaser');
const { memberBriefEmail, briefFooter } = await import('@/lib/subscribers');

describe('brief teaser', () => {
  it('uses the theme line of older briefs', () => {
    expect(briefTeaser('# D\n\n## Editor\'s brief\n\nTheme: Assab claims [spread](https://x.y) widely.\n\n- **A**')).toBe('Assab claims spread widely.');
  });
  it('uses the first sentence of an executive summary', () => {
    expect(briefTeaser("# D\n\n## Editor's brief\n\nEthiopian officials **renewed** claims on [Assab](https://a.b) this week. A second point.\n\nMore.")).toBe('Ethiopian officials renewed claims on Assab this week.');
  });
  it('is empty without a summary', () => {
    expect(briefTeaser('# D\n\n## Rebut: x\n\n- **[a](b)**')).toBeNull();
  });
});

describe('member brief email', () => {
  it('ends with an unsubscribe link for that kind and one-click headers, and no Portal link', () => {
    const m = memberBriefEmail('# Daily brief', { unsubscribeToken: 'tok' }, 'daily');
    expect(m.markdown).toMatch(/Turn off these emails by \[unsubscribing\]\(http[^)]*\/subscribe\/leave\?u=tok&k=daily\)\.$/);
    expect(m.markdown).not.toMatch(/Open in the Portal|Settings\./);
    expect(m.headers['List-Unsubscribe']).toMatch(/\/api\/subscribe\/leave\?u=tok&k=daily>$/);
    expect(m.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(memberBriefEmail('x', { unsubscribeToken: 't' }, 'weekly').markdown).toContain('the weekly digest');
  });
  it('subscribers get the same footer wording', () => {
    expect(briefFooter('Why.', 'https://l')).toBe('\n\n---\nWhy. Turn off these emails by [unsubscribing](https://l).');
  });
});
