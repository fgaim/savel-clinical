/**
 * A brief's one-line teaser for lists (Dashboard, Situation Briefs): its "Theme:" line in briefs
 * written before the executive-summary format, else the first sentence of the editor's brief.
 * Plain text: links keep their words.
 */
export function briefTeaser(markdown: string): string | null {
  const theme = markdown.match(/^Theme:\s*(.+)$/m)?.[1];
  const summary = markdown.match(/^## Editor's brief\n+([^\n#][^\n]*)/m)?.[1];
  const text = (theme ?? summary)?.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_]/g, '').trim();
  if (!text) return null;
  return theme ? text : (text.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text);
}
