/** Evidence snapshots: a local copy (with SHA-256) plus a Wayback Machine copy. */
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { getSetting } from '@/lib/settings';
import { createLogger } from '@/lib/logger';

const log = createLogger('snapshot');

async function post<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const res = await fetch(`${config.collectorUrl()}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  return (await res.json()) as T;
}

export async function snapshotItem(itemId: string): Promise<void> {
  const it = await prisma.item.findUnique({ where: { id: itemId }, select: { id: true, url: true, snapshotAt: true, archiveUrl: true } });
  if (!it || it.snapshotAt) return;
  type Local = { path?: string; sha256?: string; error?: string };
  const local: Local = await post<Local>('/snapshot', { url: it.url, key: it.id }, 90_000).catch((e): Local => ({ error: (e as Error).message }));
  let archive: { archive_url?: string; error?: string } = {};
  if ((await getSetting<boolean>('evidence.wayback')) && !it.archiveUrl) {
    archive = await post<{ archive_url?: string; error?: string }>('/archive', { url: it.url }, 150_000).catch((e) => ({ error: (e as Error).message }));
  }
  const errors = [local.error && `local: ${local.error}`, archive.error && `wayback: ${archive.error}`].filter(Boolean).join('; ');
  const archiveUrl = archive.archive_url ?? it.archiveUrl;
  const succeeded = Boolean(local.path || archiveUrl);
  await prisma.item.update({
    where: { id: itemId },
    data: {
      snapshotAt: succeeded ? new Date() : null,
      snapshotPath: local.path ?? null,
      snapshotSha256: local.sha256 ?? null,
      archiveUrl,
      snapshotError: errors || null,
    },
  });
  log.info({ itemId, local: !!local.path, archive: !!archiveUrl, errors }, 'snapshot');
}
