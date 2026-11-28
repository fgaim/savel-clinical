import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { requireApiAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { apiError } from '@/lib/api-error';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const it = await prisma.item.findUnique({ where: { id }, select: { screenshotPath: true } });
  if (!it?.screenshotPath) return apiError(404, 'no screenshot');
  const root = path.resolve(config.dataDir());
  const file = path.resolve(root, it.screenshotPath);
  if (!file.startsWith(`${root}${path.sep}`)) return apiError(400, 'invalid path');
  try {
    const data = await readFile(file);
    return new Response(data, { headers: { 'Content-Type': file.endsWith('.png') ? 'image/png' : 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' } });
  } catch {
    return apiError(404, 'screenshot file missing');
  }
}
