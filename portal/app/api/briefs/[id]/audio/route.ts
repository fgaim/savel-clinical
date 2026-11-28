import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { hit } from '@/lib/rate-limit';
import { enqueueSpeech } from '@/lib/queue';
import { AUDIO_CLAIM_STALE_MS, briefAudioPath, briefSpeech, speechHash } from '@/lib/speech';
import { fileAudioResponse, liveAudioResponse } from '@/lib/live-audio';

/**
 * The brief read aloud (E185). Briefs are shared, so the first listener's recording serves
 * everyone after, until the brief's text changes. GET plays it (or streams it while it is being
 * made); POST asks for it when there is none for the current text.
 */
type Params = { params: Promise<{ id: string }> };

async function state(id: string) {
  const b = await prisma.brief.findUnique({ where: { id }, select: { kind: true, date: true, markdown: true, audioStatus: true, audioHash: true, audioAt: true } });
  if (!b) return null;
  const hash = speechHash(briefSpeech(b.markdown, b.kind, b.date));
  const current = b.audioHash === hash;
  const generating = current && b.audioStatus === 'GENERATING' && !!b.audioAt && Date.now() - b.audioAt.getTime() < AUDIO_CLAIM_STALE_MS;
  return { hash, ready: current && b.audioStatus === 'READY', generating };
}

export async function GET(req: Request, { params }: Params) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const { id } = await params;
  const s = await state(id);
  if (!s) return apiError(404, 'brief not found');
  const mp3 = briefAudioPath(id, s.hash);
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
  if (!s) return apiError(404, 'brief not found');
  if (s.ready || s.generating) return Response.json({ status: s.ready ? 'ready' : 'generating', hash: s.hash });
  if (!(await hit(`brief-audio:${user.id}`, { limit: 20, windowSec: 60 * 60 }))) return apiError(429, 'Too many recordings asked for. Try again in an hour.');
  // Conditioned on what was just read, so two listeners arriving together queue one recording.
  const { count } = await prisma.brief.updateMany({
    where: { id, OR: [{ audioHash: { not: s.hash } }, { audioHash: null }, { audioStatus: { not: 'GENERATING' } }, { audioAt: { lt: new Date(Date.now() - AUDIO_CLAIM_STALE_MS) } }] },
    data: { audioStatus: 'GENERATING', audioHash: s.hash, audioPath: briefAudioPath(id, s.hash), audioError: null, audioAt: new Date() },
  });
  if (count) {
    try {
      await enqueueSpeech({ kind: 'brief', briefId: id });
    } catch (e) {
      await prisma.brief.updateMany({ where: { id, audioHash: s.hash }, data: { audioStatus: 'FAILED', audioError: 'Could not queue the recording' } });
      throw e;
    }
    await audit(user.id, 'brief.audio', `brief:${id}`);
  }
  return Response.json({ status: 'generating', hash: s.hash });
}
