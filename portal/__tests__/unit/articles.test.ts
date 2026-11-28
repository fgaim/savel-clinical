import { describe, expect, it } from 'vitest';
import { articleFile, byline, citedUrls, DEFAULT_BYLINE, parseArticle, slugify } from '@/lib/articles';
import { articleSpeech } from '@/lib/speech';

const file = `---
title: "Sea Access Is Not Sovereignty"
slug: sea-access
dek: "One sentence."
authors: [A. Writer, B. Writer]
date: 2026-11-21
topics: [sovereignty-red-sea]
items: [KFXHXQ]
canonical_url:
---

# Sea Access Is Not Sovereignty

Eritrea's border was set by treaty ([EEBC Decision](https://legal.un.org/riaa/cases/vol_XXV/83-195.pdf)), as [Resolution 390 (V)](https://documents.un.org/api/symbol/access?s=A/RES/390%28V%29&l=en&t=pdf) shows.

## Sources

1. [EEBC Decision](https://legal.un.org/riaa/cases/vol_XXV/83-195.pdf)
`;

describe('an article file', () => {
  const a = parseArticle(file, 'folder-name', new Date('2026-01-01'));

  it('reads its front matter and drops the title line from the body', () => {
    expect(a).toMatchObject({ slug: 'sea-access', title: 'Sea Access Is Not Sovereignty', dek: 'One sentence.', authors: ['A. Writer', 'B. Writer'], topics: ['sovereignty-red-sea'], itemIds: ['KFXHXQ'], canonicalUrl: null, lang: 'en' });
    expect(a.date.toISOString().slice(0, 10)).toBe('2026-11-21');
    expect(a.markdown.startsWith("Eritrea's border")).toBe(true);
  });

  it('falls back to the folder name and the file date', () => {
    const b = parseArticle('---\ntitle: A title here\n---\n\nA body long enough to be an article.', 'manufactured-pretext', new Date('2026-11-20T10:00:00Z'));
    expect(b.slug).toBe('manufactured-pretext');
    expect(b.date.toISOString().slice(0, 10)).toBe('2026-11-20');
    expect(b.authors).toEqual([]);
  });

  it('is refused without front matter or a body', () => {
    expect(() => parseArticle('# Just a title\n\nText', 'x', new Date())).toThrow(/front matter/);
    expect(() => parseArticle('---\ntitle: A title\n---\n# A title\n', 'x', new Date())).toThrow(/no body/);
  });

  it('survives an export and a re-import unchanged', () => {
    const again = parseArticle(articleFile({ ...a }), 'other', new Date('2020-01-01'));
    expect(again).toEqual({ ...a });
  });
});

describe('bylines and slugs', () => {
  it('defaults the byline', () => {
    expect(byline([])).toBe(DEFAULT_BYLINE);
    expect(byline(['A', 'B'])).toBe('A, B');
  });
  it('makes URL-safe slugs', () => {
    expect(slugify('Anatomy of Ethiopia’s Manufactured Pretext!')).toBe('anatomy-of-ethiopias-manufactured-pretext');
  });
});

describe('cited links', () => {
  it('lists each linked URL once', () => {
    expect(citedUrls(parseArticle(file, 'x', new Date()).markdown)).toEqual([
      'https://legal.un.org/riaa/cases/vol_XXV/83-195.pdf',
      'https://documents.un.org/api/symbol/access?s=A/RES/390%28V%29&l=en&t=pdf',
    ]);
  });
});

describe('an article as it is heard', () => {
  it('opens with its title and byline, keeps linked phrases, drops sources in parentheses and the source list', () => {
    const a = parseArticle(file, 'x', new Date());
    const spoken = articleSpeech(a.title, byline([]), a.markdown);
    expect(spoken).toBe("# Sea Access Is Not Sovereignty.\nBy erena dot F Y I Editorial.\n\nEritrea's border was set by treaty, as [Resolution 390 (V)](https://documents.un.org/api/symbol/access?s=A/RES/390%28V%29&l=en&t=pdf) shows.");
  });
});
