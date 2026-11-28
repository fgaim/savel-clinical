/**
 * Mentions in comments (E122). The comment box inserts `@[Name](user:ID)`; the id is what
 * notifies, so renaming a person never breaks an old mention.
 */
const TOKEN = /@\[([^\]\n]{1,80})\]\(user:([A-Za-z0-9_-]{1,40})\)/g;

export function mentionToken(name: string, id: string): string {
  return `@[${name.replace(/[[\]\n]/g, '')}](user:${id})`;
}

/** Ids mentioned in a body, each once, in order. */
export function mentionedIds(body: string): string[] {
  return [...new Set([...body.matchAll(TOKEN)].map((m) => m[2]))];
}

/** Markdown for display: a mention reads as a bold @Name. */
export function renderMentions(body: string): string {
  return body.replace(TOKEN, (_, name: string) => `**@${name}**`);
}

/** Plain text for notifications and email (no markdown, no tokens). */
export function plainMentions(body: string): string {
  return body.replace(TOKEN, (_, name: string) => `@${name}`);
}
