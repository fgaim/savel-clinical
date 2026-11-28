/** Admin → Configuration sub-pages: one per settings group (lib/settings.ts `group`). */
export const CONFIG_GROUPS = [
  { slug: 'features', id: 'Features', text: 'Which features appear in the sidebar. Hiding is not disabling: pages still open from links, and data keeps being collected and analysed. Show a feature when the team is ready for it.' },
  { slug: 'models', id: 'Models', text: 'Which models do the work. Every call goes through LMGuard.' },
  { slug: 'budget', id: 'Budget', text: 'How much erena may spend on AI each month, and when admins are warned.' },
  { slug: 'briefs', id: 'Briefs', text: 'When the daily brief and weekly digest are written and emailed. Who receives them is under Subscribers and in each member\'s Settings.' },
  { slug: 'pipeline', id: 'Pipeline', text: 'Switch AI processing and agent drafting on or off.' },
  { slug: 'publishing', id: 'Publishing', text: 'The public site and the rules for what reaches it.' },
  { slug: 'evidence', id: 'Evidence', text: 'How evidence is preserved.' },
  { slug: 'email', id: 'Email', text: 'The sender address for every email erena sends (Resend). Brief emails are under Briefs.' },
] as const;

export type ConfigGroup = (typeof CONFIG_GROUPS)[number];

export const configGroupBySlug = (slug: string) => CONFIG_GROUPS.find((g) => g.slug === slug);
export const configGroupById = (id: string) => CONFIG_GROUPS.find((g) => g.id === id);
