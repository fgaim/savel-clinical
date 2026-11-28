/** E208: which posts get their full text read, what triage sees of it, and the video embed. */
import { describe, it, expect } from 'vitest';
import { bodyForPrompt, isRootUrl, unreadableReason, wantsFullText } from '@/lib/pipeline/fulltext';
import { render } from '@/lib/pipeline/triage';
import { youtubeId } from '@/components/item-post';

const post = { platform: 'web', url: 'https://example.org/2026/11/assab-claim', text: 'Assab was always…', bodyFetchedAt: null };

describe('wantsFullText', () => {
  it('reads an article that holds only a snippet, once', () => {
    expect(wantsFullText(post)).toBe(true);
    expect(wantsFullText({ ...post, bodyFetchedAt: new Date() })).toBe(false);
  });
  it('leaves posts that are whole already, social posts and front pages alone', () => {
    expect(wantsFullText({ ...post, text: 'x'.repeat(2000) })).toBe(false);
    expect(wantsFullText({ ...post, platform: 'x' })).toBe(false);
    expect(wantsFullText({ ...post, url: 'https://example.org/' })).toBe(false);
    expect(isRootUrl('https://example.org/?p=12')).toBe(false);
  });
});

describe('triage input', () => {
  it('sends the full text without link targets when it is held, the snippet otherwise', () => {
    const base = { platform: 'web', authorName: null, authorHandle: null, signals: {}, analystNote: null, title: 'T', text: 'snippet', source: null };
    expect(render([base])).toContain('text: snippet');
    const out = render([{ ...base, body: '## Heading\n\nSee [the ruling](https://pca-cpa.org/x) and ![img](a.png).' }]);
    expect(out).toContain('full text: ## Heading\n\nSee the ruling and .');
    expect(out).not.toContain('pca-cpa.org');
    expect(bodyForPrompt('a\n\n\n\nb')).toBe('a\n\nb');
  });
});

describe('youtubeId', () => {
  it('finds the video in the usual address forms', () => {
    expect(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://m.youtube.com/shorts/abc123DEF45')).toBe('abc123DEF45');
    expect(youtubeId('https://www.youtube.com/@channel')).toBeNull();
    expect(youtubeId('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
  });
});

describe('unreadableReason', () => {
  it('states why only the snippet is shown', () => {
    expect(unreadableReason("a Google News link, and the publisher's own page was not found")).toBe('publisher page not found (Google News link)');
    expect(unreadableReason('could not fetch the page (HTTPStatusError); it may require login or block bots. Paste the text instead')).toBe('access refused or login required');
    expect(unreadableReason('The page gave no more than the search snippet.')).toBe('page contains no more than the snippet');
    expect(unreadableReason('no readable text found; paste the text instead')).toBe('no readable article text');
    expect(unreadableReason('TypeError: boom')).toBe('page could not be read');
  });
});
