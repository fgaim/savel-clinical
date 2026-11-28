import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { requireApiAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { apiError } from '@/lib/api-error';

/**
 * Download the stored snapshot. Always an attachment with a sandbox CSP: archived pages are
 * untrusted HTML and must never render on the Portal's origin.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const it = await prisma.item.findUnique({ where: { id }, select: { snapshotPath: true, snapshotSha256: true } });
  if (!it?.snapshotPath) return apiError(404, 'no snapshot');
  const root = path.resolve(config.dataDir());
  const file = path.resolve(root, it.snapshotPath);
  if (!file.startsWith(`${root}${path.sep}`)) return apiError(400, 'invalid path');
  try {
    const data = await readFile(file);
    return new Response(data, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="erena-snapshot-${id}.html"`,
        'Content-Security-Policy': 'sandbox',
        'X-Content-Type-Options': 'nosniff',
        ...(it.snapshotSha256 ? { 'X-Snapshot-SHA256': it.snapshotSha256 } : {}),
      },
    });
  } catch {
    return apiError(404, 'snapshot file missing');
  }
}
