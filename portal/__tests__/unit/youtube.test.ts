import { describe, expect, it } from 'vitest';
import { isYouTubeFeed, isYouTubeUrl, youTubeFeedUrl } from '@/lib/youtube';

describe('YouTube channels as feeds (E163)', () => {
  it('turns a channel id link into its feed without looking anything up', async () => {
    expect(await youTubeFeedUrl('https://www.youtube.com/channel/UCXUFyN9Ys5tiIHgJFQKRJvA/videos')).toEqual({ url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCXUFyN9Ys5tiIHgJFQKRJvA' });
    expect(await youTubeFeedUrl('youtube.com/playlist?list=PL123')).toEqual({ url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL123' });
  });
  it('keeps a feed as it is and refuses video links', async () => {
    const feed = 'https://www.youtube.com/feeds/videos.xml?channel_id=UCXUFyN9Ys5tiIHgJFQKRJvA';
    expect(isYouTubeFeed(feed)).toBe(true);
    expect(await youTubeFeedUrl(feed)).toEqual({ url: feed });
    expect('error' in (await youTubeFeedUrl('https://www.youtube.com/watch?v=abc'))).toBe(true);
  });
  it('recognises YouTube links', () => {
    expect(isYouTubeUrl('https://m.youtube.com/@x')).toBe(true);
    expect(isYouTubeUrl('https://example.com/youtube.com/')).toBe(false);
  });
});
