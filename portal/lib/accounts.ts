/**
 * Public accounts as the collector stores them: one handle format per platform, so an account
 * an editor adds by its profile link matches the posts collected from it.
 *   x, tiktok: @name (lower case: these handles are case-insensitive)   youtube: @handle
 *   telegram: @channel   reddit: /u/name   facebook: page name   wikipedia: user name
 */

export type Account = { platform: string; handle: string; publicUrl: string };

const HOST: [RegExp, string][] = [[/^(x|twitter)\.com$/, 'x'], [/^tiktok\.com$/, 'tiktok'], [/^youtube\.com$/, 'youtube'], [/^t\.me$/, 'telegram'], [/^reddit\.com$/, 'reddit'], [/^facebook\.com$/, 'facebook'], [/^[a-z]+\.wikipedia\.org$/, 'wikipedia']];
const NOT_A_NAME = new Set(['home', 'search', 'explore', 'i', 'intent', 'share', 'hashtag', 'watch', 'results', 'channel', 'c', 'user', 'profile.php', 'groups', 'pages', 'login', 's', 'joinchat', 'photo.php', 'photo', 'photos', 'permalink.php', 'story.php', 'reel', 'reels', 'events', 'marketplace', 'gaming', 'watchparty', 'notes', 'media', 'video.php', 'sharer.php', 'sharer']);

function parse(raw: string): { platform: string; path: string[]; url: URL } | null {
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.|old\.)/, '');
  const platform = HOST.find(([re]) => re.test(host))?.[1];
  if (!platform) return null;
  return { platform, path: url.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s)), url };
}

/** The account a profile link (or a link to one of its posts) belongs to, or null. */
export function accountFromUrl(raw: string): Account | null {
  const p = parse(raw);
  if (!p) return null;
  const [a, b] = p.path;
  let handle: string | null = null;
  switch (p.platform) {
    case 'x': handle = a && !NOT_A_NAME.has(a.toLowerCase()) ? `@${a.toLowerCase()}` : null; break;
    case 'tiktok': handle = a?.startsWith('@') ? a.toLowerCase() : null; break;
    case 'youtube': handle = a?.startsWith('@') ? a : null; break;
    case 'telegram': handle = a === 's' ? (b ? `@${b}` : null) : a && !NOT_A_NAME.has(a.toLowerCase()) ? `@${a}` : null; break;
    case 'reddit': handle = (a === 'u' || a === 'user') && b ? `/u/${b}` : null; break;
    case 'facebook': handle = a && !NOT_A_NAME.has(a.toLowerCase()) ? a : null; break;
    case 'wikipedia': handle = a === 'wiki' && b?.startsWith('User:') ? b.slice(5).replace(/_/g, ' ') : null; break;
  }
  if (!handle || handle === '@') return null;
  return { platform: p.platform, handle, publicUrl: p.url.toString() };
}

/**
 * The handle a collected post's own link shows, for platforms whose collectors leave it empty
 * (X, TikTok, Facebook: they arrive through web search). Facebook's page name in lower case, like
 * X's: the same page is linked as "AmharaMediaCorporation" and "amharamediacorporation". A group
 * post's link names the group, not who posted, so it gives none.
 */
export function handleFromPostUrl(platform: string, url: string): string | null {
  if (platform !== 'x' && platform !== 'tiktok' && platform !== 'facebook') return null;
  const acc = accountFromUrl(url);
  if (acc?.platform !== platform) return null;
  return platform === 'facebook' ? acc.handle.toLowerCase() : acc.handle;
}

/** Where an account's posts live, to find posts collected before the account was known. */
export function postUrlPrefix(a: Pick<Account, 'platform' | 'handle'>): string | null {
  if (a.platform === 'x') return `https://x.com/${a.handle.slice(1)}/`;
  if (a.platform === 'tiktok') return `https://tiktok.com/${a.handle}/`;
  return null;
}
