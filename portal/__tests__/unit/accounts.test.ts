import { describe, expect, it } from 'vitest';
import { accountFromUrl, handleFromPostUrl, postUrlPrefix } from '@/lib/accounts';

describe('public accounts from links (E161)', () => {
  it('reads profile links in the collector’s handle format', () => {
    expect(accountFromUrl('https://twitter.com/SomeOne')).toMatchObject({ platform: 'x', handle: '@someone' });
    expect(accountFromUrl('x.com/SomeOne/status/123')).toMatchObject({ platform: 'x', handle: '@someone' });
    expect(accountFromUrl('https://www.youtube.com/@EthioForum/videos')).toMatchObject({ platform: 'youtube', handle: '@EthioForum' });
    expect(accountFromUrl('https://t.me/s/zemedkun')).toMatchObject({ platform: 'telegram', handle: '@zemedkun' });
    expect(accountFromUrl('https://t.me/zemedkun/123')).toMatchObject({ platform: 'telegram', handle: '@zemedkun' });
    expect(accountFromUrl('https://old.reddit.com/user/EP-09')).toMatchObject({ platform: 'reddit', handle: '/u/EP-09' });
    expect(accountFromUrl('https://www.tiktok.com/@ebc_TikTok')).toMatchObject({ platform: 'tiktok', handle: '@ebc_tiktok' });
  });

  it('refuses links that are not one account', () => {
    expect(accountFromUrl('https://x.com/search?q=eritrea')).toBeNull();
    expect(accountFromUrl('https://youtube.com/watch?v=abc')).toBeNull();
    expect(accountFromUrl('https://example.com/about')).toBeNull();
    expect(accountFromUrl('not a link')).toBeNull();
  });

  it('finds the author of X, TikTok and Facebook posts from their links', () => {
    expect(handleFromPostUrl('x', 'https://x.com/yonast98/status/2118354217874153853')).toBe('@yonast98');
    expect(handleFromPostUrl('youtube', 'https://youtube.com/watch?v=x')).toBeNull();
    expect(handleFromPostUrl('facebook', 'https://www.facebook.com/AmharaMediaCorporation/videos/%E1%88%88/472624142912585/')).toBe('amharamediacorporation');
    expect(handleFromPostUrl('facebook', 'https://www.facebook.com/61588177851433/videos/x/1/')).toBe('61588177851433');
    // A group post names the group, not who posted; photo and reel links name no one.
    expect(handleFromPostUrl('facebook', 'https://www.facebook.com/groups/2066568313720734/posts/2916589615385262/')).toBeNull();
    expect(handleFromPostUrl('facebook', 'https://www.facebook.com/photo.php?fbid=1&set=gm.2&type=3')).toBeNull();
    expect(handleFromPostUrl('facebook', 'https://www.facebook.com/reel/123')).toBeNull();
    expect(postUrlPrefix({ platform: 'x', handle: '@yonast98' })).toBe('https://x.com/yonast98/');
  });
});
