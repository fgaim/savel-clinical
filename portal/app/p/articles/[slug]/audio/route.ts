import { getSetting } from '@/lib/settings';
import { prisma } from '@/lib/prisma';
import { apiError } from '@/lib/api-error';
import { docAudioPath } from '@/lib/speech';
import { fileAudioResponse } from '@/lib/live-audio';

/**
 * A published article read aloud, on the public site (E209 phase 2): the recording of the version
 * as published, made when it was published. Only a finished recording is served (with seeking);
 * the public cannot ask for one to be made.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!(await getSetting<boolean>('public.siteEnabled'))) return apiError(404, 'Not found');
  const { slug } = await params;
  const a = await prisma.article.findUnique({ where: { slug }, select: { id: true, publishedAt: true, retractedAt: true, publishedAudioHash: true, publishedAudioStatus: true } });
  if (!a?.publishedAt || a.retractedAt || a.publishedAudioStatus !== 'READY' || !a.publishedAudioHash) return apiError(404, 'Not found');
  const res = await fileAudioResponse(docAudioPath('articles', a.id, a.publishedAudioHash), req.headers.get('range'), 'public, max-age=3600');
  return res ?? apiError(404, 'Not found');
}
