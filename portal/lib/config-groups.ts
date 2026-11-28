/** Admin → Configuration sub-pages: one per settings group (lib/settings.ts `group`). */
export const CONFIG_GROUPS = [
  { slug: 'features', id: 'Features', text: 'Which modules appear. Hiding is not disabling: data keeps being computed, and pages still open from links.' },
  { slug: 'models', id: 'Models', text: 'Which models do each clinical task. Every call goes through LMGuard, so commercial APIs and local open-weight models are interchangeable. LLMs never compute a flag.' },
  { slug: 'pipeline', id: 'Pipeline', text: 'Switch AI processing on or off, and serve cached outputs for repeatable demos.' },
  { slug: 'clinical', id: 'Clinical', text: 'Worklist and follow-up behaviour. Rule thresholds live in Rules (versioned, with clinical approval), not here.' },
  { slug: 'budget', id: 'Budget', text: 'How much Savel Clinical may spend on AI each month, and when admins are warned.' },
  { slug: 'email', id: 'Email', text: 'The sender address for every email (Resend), and whether the clinic brief is emailed.' },
] as const;

export type ConfigGroup = (typeof CONFIG_GROUPS)[number];

export const configGroupBySlug = (slug: string) => CONFIG_GROUPS.find((g) => g.slug === slug);
export const configGroupById = (id: string) => CONFIG_GROUPS.find((g) => g.id === id);
