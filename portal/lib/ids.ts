const TRACKING = /^(utm_[a-z]+|ref|source|src|fbclid|gclid|igshid|si|s|t)$/i;

/** Normalise URLs so the same post/article from different sources dedupes (Item.canonicalUrl is unique). */
export function canonicalUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return raw.trim();
  }
  u.hash = '';
  u.protocol = 'https:';
  u.hostname = u.hostname.replace(/^(www\.|m\.|mobile\.)/, '').replace(/^twitter\.com$/, 'x.com');
  for (const key of [...u.searchParams.keys()]) {
    // Keep YouTube's `v` and comment `lc`; drop tracking params everywhere.
    if (TRACKING.test(key)) u.searchParams.delete(key);
  }
  // An X post has one address: "/photo/1", "/video/1", "/analytics" and the like are views of it,
  // and handles are not case-sensitive.
  if (u.hostname === 'x.com') {
    const post = u.pathname.match(/^\/([^/]+)\/status\/(\d+)/);
    if (post) {
      u.pathname = `/${post[1].toLowerCase()}/status/${post[2]}`;
      u.search = '';
    }
  }
  // Google News RSS wraps articles in redirect URLs that are stable per article; keep them as-is.
  let s = u.toString();
  if (s.endsWith('/') && u.pathname !== '/') s = s.slice(0, -1);
  return s;
}
