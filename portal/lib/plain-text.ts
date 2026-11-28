/**
 * Markdown → text ready to paste into a social post, comment box or email, where Markdown does
 * not render. Links become "text (url)" so citations survive; emphasis, headings and quote
 * markers are dropped; list markers stay readable.
 */
export function toPostText(md: string): string {
  const links: string[] = [];
  const keep = (s: string) => `\u0000${links.push(s) - 1}\u0000`;
  let s = md.replace(/\r\n/g, '\n');
  // Links first, out of reach of the emphasis rules (URLs often contain _ and *).
  // Internal workspace paths (e.g. /knowledge/...) are stripped to their citation label so
  // copied text never leaks broken internal paths onto external platforms.
  s = s.replace(/!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, text: string, url: string) => {
    const t = text.trim();
    if (!/^https?:\/\//i.test(url)) return keep(t);
    return keep(!t || t === url || /^https?:\/\//.test(t) ? url : `${t} (${url})`);
  });
  s = s.replace(/<(https?:\/\/[^>\s]+)>/g, (_, url: string) => keep(url));
  s = s.replace(/https?:\/\/[^\s)]+/g, (url) => keep(url));
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, (_, c: string) => keep(c)); // escaped characters stay literal
  s = s
    .replace(/^ {0,3}#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/gm, '$1') // headings
    .replace(/^ {0,3}>\s?/gm, '') // block quotes
    .replace(/^(\s*)[*+]\s+/gm, '$1- ') // bullets as "- "
    .replace(/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, '') // horizontal rules
    .replace(/`{1,3}([^`]*)`{1,3}/g, '$1') // inline code
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2') // bold
    .replace(/(?<![\w*])([*_])(?=\S)([^*_\n]*?\S)\1(?![\w*])/g, '$2') // italic
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => links[Number(i)]);
}
