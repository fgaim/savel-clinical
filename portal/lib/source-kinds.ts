/** Source kinds and what their forms ask for: no server imports, so client forms can use it. */
export const SOURCE_KINDS = ['rss', 'gdelt', 'searxng', 'reddit', 'telegram', 'youtube', 'wikipedia', 'openalex'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export const SOURCE_CATEGORIES = ['news', 'social', 'analysis', 'reference'] as const;

/** What each kind needs, in words an admin can act on. `main` is the one field the kind is built on. */
export const KIND_META: Record<SourceKind, { label: string; hint: string; main: { key: 'url' | 'query' | 'subreddit' | 'channel' | 'pages'; label: string; placeholder: string } }> = {
  rss: { label: 'News feed (RSS)', hint: 'A site or Google News search that publishes an RSS or Atom feed. A YouTube channel link works too.', main: { key: 'url', label: 'Feed address', placeholder: 'https://example.com/feed/' } },
  gdelt: { label: 'GDELT news search', hint: 'Worldwide news indexed by GDELT, matched by a search.', main: { key: 'query', label: 'Search', placeholder: 'Eritrea' } },
  searxng: { label: 'Web search', hint: 'Our own search engine; use site: to search one platform, such as site:x.com.', main: { key: 'query', label: 'Search', placeholder: 'site:x.com Eritrea Assab' } },
  reddit: { label: 'Reddit', hint: 'New posts in a subreddit, optionally only those matching a search.', main: { key: 'subreddit', label: 'Subreddit', placeholder: 'Eritrea' } },
  telegram: { label: 'Telegram channel', hint: 'Posts in a public Telegram channel.', main: { key: 'channel', label: 'Channel name', placeholder: 'channelname' } },
  youtube: { label: 'YouTube search', hint: 'Recent videos matching a search, with their comments. To follow one channel, choose YouTube channel instead.', main: { key: 'query', label: 'Search', placeholder: 'Eritrea Assab' } },
  wikipedia: { label: 'Wikipedia articles', hint: 'Edits to the articles listed, one title per line.', main: { key: 'pages', label: 'Article titles', placeholder: 'Eritrea\nAssab' } },
  openalex: { label: 'Scholarship (OpenAlex)', hint: 'Academic articles, preprints and reports matching a search.', main: { key: 'query', label: 'Search', placeholder: 'Eritrea' } },
};

/** The form's main field for a saved source. */
export function mainField(kind: SourceKind, url: string, params: Record<string, unknown>): string {
  const key = KIND_META[kind].main.key;
  if (key === 'url') return url;
  if (key === 'pages') return Array.isArray(params.pages) ? params.pages.join('\n') : '';
  return typeof params[key] === 'string' ? (params[key] as string) : '';
}

/** YouTube channels are added by their link and collected through the channel's feed (lib/youtube.ts). */
export const YOUTUBE_CHANNEL = { key: 'youtube', label: 'Channel link', hint: 'The channel’s link, such as https://www.youtube.com/@channelname. Its new videos are collected through the channel’s own feed.', placeholder: 'https://www.youtube.com/@channelname' };
