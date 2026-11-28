import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { sourceFromForm } = await import('@/lib/sources');
const { mainField } = await import('@/lib/source-kinds');

describe('sources added or edited in the Portal', () => {
  it('builds each kind from its main field', () => {
    expect(sourceFromForm('rss', { main: ' https://x.org/feed/ ', prefilter: true })).toEqual({ url: 'https://x.org/feed/', params: { prefilter: true } });
    expect(sourceFromForm('reddit', { main: 'r/Eritrea', query: 'Assab', prefilter: false }).params).toEqual({ subreddit: 'Eritrea', query: 'Assab' });
    expect(sourceFromForm('telegram', { main: 'https://t.me/s/somechannel', prefilter: false }).params).toEqual({ channel: 'somechannel' });
    expect(sourceFromForm('wikipedia', { main: 'Eritrea\n\n Assab \n', prefilter: false }).params).toEqual({ pages: ['Eritrea', 'Assab'] });
  });

  it('keeps settings the form does not show, and drops cleared ones', () => {
    const prev = { query: 'old', max_videos: 5, max_comments: 40, prefilter: true };
    expect(sourceFromForm('youtube', { main: 'Eritrea Assab', prefilter: false }, prev).params).toEqual({ query: 'Eritrea Assab', max_videos: 5, max_comments: 40 });
    expect(sourceFromForm('reddit', { main: 'Ethiopia', query: ' ', prefilter: false }, { subreddit: 'x', query: 'Eritrea' }).params).toEqual({ subreddit: 'Ethiopia' });
  });

  it('reads the main field back for the edit form', () => {
    expect(mainField('rss', 'https://x.org/feed/', {})).toBe('https://x.org/feed/');
    expect(mainField('wikipedia', '', { pages: ['Eritrea', 'Assab'] })).toBe('Eritrea\nAssab');
    expect(mainField('searxng', '', { query: 'site:x.com Eritrea' })).toBe('site:x.com Eritrea');
  });
});
