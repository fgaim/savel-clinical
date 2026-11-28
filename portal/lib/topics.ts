import { TOPICS } from '@/lib/pipeline/triage-topics';

/** Plain-language names for the triage topics (shown to people; the slugs stay internal). */
export const TOPIC_LABELS: Record<(typeof TOPICS)[number], string> = {
  'sovereignty-red-sea': 'Sovereignty and the Red Sea',
  'border-eebc': 'The border ruling',
  'war-threats': 'War threats',
  history: 'History',
  diplomacy: 'Diplomacy',
  'sanctions-pressure': 'Sanctions and pressure',
  tigray: 'Tigray',
  diaspora: 'Diaspora',
  harassment: 'Harassment of Eritreans',
  'human-rights': 'Human rights',
  'economy-development': 'Economy and development',
  migration: 'Migration',
  'media-narratives': 'Media narratives',
  regional: 'The region',
  other: 'Other',
};

export const topicLabel = (t: string) => TOPIC_LABELS[t as keyof typeof TOPIC_LABELS] ?? t;
export { TOPICS };
