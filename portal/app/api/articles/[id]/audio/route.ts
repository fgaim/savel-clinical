import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { hit } from '@/lib/rate-limit';
import { enqueueSpeech } from '@/lib/queue';
import { byline } from '@/lib/articles';
import { AUDIO_CLAIM_STALE_MS, articleSpeech, docAudioPath, speechHash } from '@/lib/speech';
import { fileAudioResponse, liveAudioResponse } from '@/lib/live-audio';

/**
 * The article read aloud (E209), as for briefs: the first listener's recording serves everyone
 * after, until the text changes. GET plays it (or streams it while it is being made); POST asks for it.
 */
type Params = { params: Promise<{ id: string }> };

async function state(id: string) {
  const a = await prisma.article.findUnique({ where: { id }, select: { title: true, authors: true, markdown: true, audioStatus: true, audioHash: true, audioAt: true } });
  if (!a) return null;
  const hash = speechHash(articleSpeech(a.title, byline(a.authors), a.markdown));
  const current = a.audioHash === hash;
  const generating = current && a.audioStatus === 'GENERATING' && !!a.audioAt && Date.now() - a.audioAt.getTime() < AUDIO_CLAIM_STALE_MS;
  return { hash, ready: current && a.audioStatus === 'READY', generating };
}

export async function GET(req: Request, { params }: Params) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const s = await state(id);
  if (!s) return apiError(404, 'article not found');
  const mp3 = docAudioPath('articles', id, s.hash);
  if (s.ready) {
    const res = await fileAudioResponse(mp3, req.headers.get('range'));
    if (res) return res;
  }
  if (s.generating) return liveAudioResponse(mp3, async () => (await state(id))?.generating ?? false);
  return apiError(404, 'no recording of this version yet');
}

export async function POST(_req: Request, { params }: Params) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const s = await state(id);
  if (!s) return apiError(404, 'article not found');
  if (s.ready || s.generating) return Response.json({ status: s.ready ? 'ready' : 'generating', hash: s.hash });
  if (!(await hit(`article-audio:${user.id}`, { limit: 20, windowSec: 60 * 60 }))) return apiError(429, 'Too many recordings asked for. Try again in an hour.');
  // Conditioned on what was just read, so two listeners arriving together queue one recording.
  const { count } = await prisma.article.updateMany({
    where: { id, OR: [{ audioHash: { not: s.hash } }, { audioHash: null }, { audioStatus: { not: 'GENERATING' } }, { audioAt: { lt: new Date(Date.now() - AUDIO_CLAIM_STALE_MS) } }] },
    data: { audioStatus: 'GENERATING', audioHash: s.hash, audioPath: docAudioPath('articles', id, s.hash), audioError: null, audioAt: new Date() },
  });
  if (count) {
    try {
      await enqueueSpeech({ kind: 'article', articleId: id });
    } catch (e) {
      await prisma.article.updateMany({ where: { id, audioHash: s.hash }, data: { audioStatus: 'FAILED', audioError: 'Could not queue the recording' } });
      throw e;
    }
    await audit(user.id, 'article.audio', `article:${id}`);
  }
  return Response.json({ status: 'generating', hash: s.hash });
}
