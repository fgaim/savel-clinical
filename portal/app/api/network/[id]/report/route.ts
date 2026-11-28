import { requireApiAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';

type Member = { platform: string; handle: string };
type Ev = { a: string; b: string; kind: string; itemA: string; itemB: string; similarity?: number; claimId?: string; hashtag?: string; gapMinutes: number };

/** Network report: members, the paired evidence and verbatim excerpts, for platforms or publication. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const c = await prisma.coordinationCluster.findUnique({ where: { id } });
  if (!c) return apiError(404, 'not found');
  const items = await prisma.item.findMany({ where: { id: { in: c.itemIds } }, select: { id: true, url: true, platform: true, authorHandle: true, text: true, publishedAt: true, collectedAt: true, archiveUrl: true } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const ev = (c.evidence as Ev[]) ?? [];
  const md = [
    `# Coordinated activity report`,
    `_Generated ${new Date().toISOString()} by erena.fyi · status: ${c.status.toLowerCase()} · ${c.memberCount} accounts · ${c.itemIds.length} items · ${c.firstSeen.toISOString().slice(0, 10)} to ${c.lastSeen.toISOString().slice(0, 10)}_`,
    `**Method:** ${c.method.replace('_', ' ')}. Accounts are linked when they post near-duplicate text within hours of each other, push the same claims within 24 hours, or join a burst of the same uncommon hashtag within 6 hours. Accounts are identified only by their public handles.`,
    `## Accounts`,
    (c.members as Member[]).map((m) => `- ${m.platform}: ${m.handle}`).join('\n'),
    `## Evidence (${ev.length} links)`,
    ev.slice(0, 60).map((e) => {
      const a = byId.get(e.itemA), b = byId.get(e.itemB);
      return [`### ${e.a} ↔ ${e.b} · ${e.kind.replace('_', ' ')}${e.hashtag ? ` · #${e.hashtag}` : ''}${e.similarity ? ` · similarity ${e.similarity.toFixed(2)}` : ''} · ${e.gapMinutes} min apart`, a ? `- ${a.url}${a.archiveUrl ? ` (archived: ${a.archiveUrl})` : ''}\n  > ${a.text.replace(/\s+/g, ' ').slice(0, 300)}` : '', b ? `- ${b.url}${b.archiveUrl ? ` (archived: ${b.archiveUrl})` : ''}\n  > ${b.text.replace(/\s+/g, ' ').slice(0, 300)}` : ''].filter(Boolean).join('\n');
    }).join('\n\n'),
    c.note ? `## Reviewer note\n\n${c.note}` : '',
    `---\nerena record: ${config.appUrl()}/network`,
  ].filter(Boolean).join('\n\n');
  await audit(user.id, 'network.report', `cluster:${id}`);
  return new Response(md, { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="erena-network-${id}.md"` } });
}
