/**
 * YouTube channels as news feeds: every channel publishes an Atom feed of its latest videos
 * (https://www.youtube.com/feeds/videos.xml?channel_id=UC…), which the RSS collector reads like
 * any other feed. People paste channel links, so this turns one into the other.
 */

const FEED = 'https://www.youtube.com/feeds/videos.xml';
const CHANNEL_ID = /^UC[\w-]{22}$/;

export const isYouTubeUrl = (u: string) => /^(https?:\/\/)?((www|m)\.)?(youtube\.com|youtu\.be)\//i.test(u.trim());

/** Already a channel feed: nothing to look up. */
export const isYouTubeFeed = (u: string) => /^https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?(channel_id|user|playlist_id)=/i.test(u.trim());

/**
 * The feed for a channel link (/channel/UC…, /@handle, /c/name, /user/name), or an error to show.
 * A handle needs one look-up of the channel page for its id.
 */
export async function youTubeFeedUrl(link: string): Promise<{ url: string } | { error: string }> {
  const raw = link.trim();
  if (isYouTubeFeed(raw)) return { url: raw };
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return { error: 'That is not a link.' }; }
  const [first, second] = u.pathname.split('/').filter(Boolean);
  if (first === 'channel' && second && CHANNEL_ID.test(second)) return { url: `${FEED}?channel_id=${second}` };
  if (first === 'playlist' && u.searchParams.get('list')) return { url: `${FEED}?playlist_id=${u.searchParams.get('list')}` };
  if (!first || !(first.startsWith('@') || first === 'c' || first === 'user')) return { error: 'Use the channel’s link, such as https://www.youtube.com/@channelname, not a video link.' };
  const page = `https://www.youtube.com/${first === 'c' || first === 'user' ? `${first}/${second}` : first}`;
  try {
    const res = await fetch(page, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', 'Accept-Language': 'en', Cookie: 'CONSENT=YES+1; SOCS=CAI' },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return { error: 'YouTube has no channel at that link.' };
    const html = await res.text();
    const id = html.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ?? html.match(/youtube\.com\/channel\/(UC[\w-]{22})/)?.[1];
    if (id) return { url: `${FEED}?channel_id=${id}` };
  } catch { /* fall through */ }
  return { error: 'Could not read the channel’s id from YouTube. On the channel, choose Share → Copy channel ID, and paste https://www.youtube.com/channel/ followed by it.' };
}

/** The handle-style link for a YouTube account stored as @handle. */
export const youTubeChannelLink = (handle: string) => `https://www.youtube.com/${handle.startsWith('@') ? handle : `@${handle}`}`;
