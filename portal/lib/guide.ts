import { readDoc } from '@/lib/docs';

/** Guide pages (like Savel's Help): Markdown under docs/, rendered for signed-in users. */
export const GUIDE_DOCS = [
  { slug: 'why', title: 'Why erena.fyi', file: 'WHY-ERENA-FYI.md', blurb: 'Our history, the information war, and why this platform exists.' },
  { slug: 'handbook', title: 'Handbook', file: 'guide/HANDBOOK.md', blurb: 'How the team works: the queues, drafts, publishing and roles.' },
  { slug: 'standards', title: 'Editorial standards', file: 'guide/STANDARDS.md', blurb: 'The rules every response follows: truth, sources, privacy and corrections.' },
  { slug: 'warsay', title: 'Warsay, the assistant', file: 'guide/WARSAY.md', blurb: 'Ask Warsay in Chat: research, analysis and drafting from everything erena knows, with its sources.' },
  { slug: 'ai-assistant', title: 'Your AI assistant', file: 'guide/AI-ASSISTANT.md', blurb: 'Connect Claude, Codex or another assistant to erena to research and write long-form pieces (editors and admins).' },
] as const;

export type GuideDoc = (typeof GUIDE_DOCS)[number];

export function guideDoc(slug: string): (GuideDoc & { markdown: string }) | null {
  const d = GUIDE_DOCS.find((g) => g.slug === slug);
  const markdown = d ? readDoc(d.file) : null;
  return d && markdown ? { ...d, markdown } : null;
}
