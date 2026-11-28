/**
 * Report packets: evidence bundles a reviewer submits to a platform's trust & safety
 * process (or to journalists and researchers). Markdown, so it pastes into any form.
 */
import type { Draft, Item } from '@/generated/prisma/client';

/** Where each platform takes reports, and the policy the harm labels map to. */
export const PLATFORM_POLICY: Record<string, { reportAt: string; policies: Record<string, string> }> = {
  x: {
    reportAt: 'https://help.x.com/forms/abusiveuser',
    policies: { ABUSE: 'X Abuse and Harassment policy', DEHUMANIZATION: 'X Hateful Conduct policy (dehumanization)', INCITEMENT: 'X Violent Speech policy (incitement)' },
  },
  youtube: {
    reportAt: 'https://support.google.com/youtube/answer/2802027',
    policies: { ABUSE: 'YouTube Harassment & cyberbullying policy', DEHUMANIZATION: 'YouTube Hate speech policy', INCITEMENT: 'YouTube Violent extremist / violent criminal organizations and incitement policy' },
  },
  facebook: {
    reportAt: 'https://www.facebook.com/help/181495968648557',
    policies: { ABUSE: 'Meta Bullying and Harassment standard', DEHUMANIZATION: 'Meta Hateful Conduct standard (dehumanizing speech)', INCITEMENT: 'Meta Violence and Incitement standard' },
  },
  instagram: {
    reportAt: 'https://help.instagram.com/192435014247952',
    policies: { ABUSE: 'Meta Bullying and Harassment standard', DEHUMANIZATION: 'Meta Hateful Conduct standard (dehumanizing speech)', INCITEMENT: 'Meta Violence and Incitement standard' },
  },
  tiktok: {
    reportAt: 'https://www.tiktok.com/legal/report/feedback',
    policies: { ABUSE: 'TikTok Harassment and Bullying guideline', DEHUMANIZATION: 'TikTok Hate Speech guideline', INCITEMENT: 'TikTok Violent Behaviors and incitement guideline' },
  },
  reddit: {
    reportAt: 'https://support.reddithelp.com/hc/en-us/requests/new',
    policies: { ABUSE: 'Reddit Rule 1 (harassment)', DEHUMANIZATION: 'Reddit Rule 1 (hate based on identity)', INCITEMENT: 'Reddit Rule 1 (encouraging violence)' },
  },
  telegram: {
    reportAt: 'mailto:abuse@telegram.org',
    policies: { ABUSE: 'Telegram Terms of Service (abuse)', DEHUMANIZATION: 'Telegram Terms of Service (hate speech)', INCITEMENT: 'Telegram Terms of Service (calls for violence)' },
  },
  wikipedia: {
    reportAt: 'https://en.wikipedia.org/wiki/Wikipedia:Administrators%27_noticeboard/Incidents',
    policies: { ABUSE: 'Wikipedia: No personal attacks', DEHUMANIZATION: 'Wikipedia: No personal attacks', INCITEMENT: 'Wikipedia: Neutral point of view / disruptive editing' },
  },
};

type PacketItem = Pick<Item, 'id' | 'url' | 'platform' | 'title' | 'text' | 'authorName' | 'authorHandle' | 'publishedAt' | 'collectedAt' | 'harm' | 'veracity' | 'target' | 'oneLiner' | 'claims' | 'snapshotSha256' | 'snapshotAt' | 'archiveUrl' | 'reviewNote'>;

function section(it: PacketItem, draft: Pick<Draft, 'body'> | null, appUrl: string): string {
  const pol = PLATFORM_POLICY[it.platform];
  const policy = it.harm && it.harm !== 'NONE' ? pol?.policies[it.harm] ?? `platform policy on ${it.harm.toLowerCase()}` : null;
  const excerpt = it.text.replace(/\s+/g, ' ').trim().slice(0, 800);
  return [
    `## ${it.title || it.url}`,
    '',
    `- **URL:** ${it.url}`,
    `- **Platform:** ${it.platform}${pol ? ` (report at ${pol.reportAt})` : ''}`,
    `- **Author (as publicly shown):** ${[it.authorName, it.authorHandle].filter(Boolean).join(' · ') || 'not stated'}`,
    `- **Published:** ${it.publishedAt ? it.publishedAt.toISOString() : 'unknown'} · **Collected:** ${it.collectedAt.toISOString()}`,
    `- **Assessment:** harm ${it.harm?.toLowerCase() ?? '-'} · veracity ${it.veracity?.toLowerCase().replace('_', ' ') ?? '-'}`,
    policy ? `- **Policy likely violated:** ${policy}` : '',
    it.archiveUrl ? `- **Archived copy:** ${it.archiveUrl}` : '',
    it.snapshotSha256 ? `- **Snapshot SHA-256 (${it.snapshotAt?.toISOString() ?? ''}):** \`${it.snapshotSha256}\`` : '',
    `- **erena record:** ${appUrl}/items/${it.id}`,
    '',
    it.oneLiner ? `**Summary:** ${it.oneLiner}` : '',
    '',
    '**Excerpt (verbatim):**',
    '',
    `> ${excerpt}${it.text.length > 800 ? ' …' : ''}`,
    it.reviewNote ? `\n**Reviewer note:** ${it.reviewNote}` : '',
    draft ? `\n**Report text:**\n\n${draft.body}` : '',
  ].filter((l) => l !== '').join('\n');
}

export function buildPacket(title: string, items: (PacketItem & { drafts?: Pick<Draft, 'body' | 'kind' | 'status'>[] })[], appUrl: string): string {
  const generated = new Date().toISOString();
  const body = items.map((it) => {
    const draft = it.drafts?.find((d) => d.kind === 'PLATFORM_REPORT' && d.status !== 'DISCARDED') ?? null;
    return section(it, draft, appUrl);
  });
  return [`# ${title}`, '', `_Evidence packet generated ${generated} by erena.fyi · ${items.length} item${items.length === 1 ? '' : 's'}_`, '', ...body.flatMap((b) => [b, '', '---', ''])].join('\n');
}
