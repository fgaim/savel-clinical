import { readDoc } from '@/lib/docs';

/** Guide pages (like Savel's Help): Markdown under docs/guide/, rendered for signed-in staff. */
export const GUIDE_DOCS = [
  { slug: 'why', title: 'Why Savel Clinical', file: 'guide/WHY.md', blurb: 'The problem in long-term care of chronic immune disease, and what this platform does about it.' },
  { slug: 'handbook', title: 'How it works', file: 'guide/HANDBOOK.md', blurb: 'Today, the worklist, flags and their rules, pre-visit briefs, the clinic brief and patient-reported data.' },
  { slug: 'safety', title: 'Safety and trust', file: 'guide/SAFETY.md', blurb: 'No LLM in the decision path, every output traceable, rules approved by a clinical lead, and what this prototype is not.' },
  { slug: 'assistant', title: 'The assistant', file: 'guide/ASSISTANT.md', blurb: 'What to ask the clinical assistant, how it cites, and when it declines.' },
] as const;

export type GuideDoc = (typeof GUIDE_DOCS)[number];

export function guideDoc(slug: string): (GuideDoc & { markdown: string }) | null {
  const d = GUIDE_DOCS.find((g) => g.slug === slug);
  const markdown = d ? readDoc(d.file) : null;
  return d && markdown ? { ...d, markdown } : null;
}
