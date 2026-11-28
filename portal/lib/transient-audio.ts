/**
 * The audio route of something read aloud for a while (E186, E191): a draft response or a Warsay
 * answer. GET plays the recording of the current text (or streams it while it is made); POST asks
 * for one. `canHear` decides who may; English only (Phonon speaks English).
 */
import fs from 'node:fs/promises';
import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { audit } from '@/lib/audit';
import { hit } from '@/lib/rate-limit';
import { enqueueSpeech, redis } from '@/lib/queue';
import { AUDIO_CLAIM_STALE_MS, partialAudioPath, speaksDraft, transientAudioPath, type Transient } from '@/lib/speech';
import { transientClaimKey, transientSpeech } from '@/lib/speech-record';
import { fileAudioResponse, liveAudioResponse } from '@/lib/live-audio';

type Params = { params: Promise<{ id: string }> };
const exists = (f: string) => fs.access(f).then(() => true, () => false);

export function transientAudioRoute(kind: Transient, canHear: (userId: string, id: string) => Promise<boolean>) {
  async function state(id: string) {
    const s = await transientSpeech(kind, id);
    if (!s) return null;
    const mp3 = transientAudioPath(kind, id, s.hash);
    const ready = await exists(mp3);
    const generating = !ready && !!(await redis().exists(transientClaimKey(kind, id, s.hash)).catch(() => 0));
    return { ...s, mp3, ready, generating };
  }

  async function GET(req: Request, { params }: Params) {
    const user = await requireApiAuth();
    if (!user) return apiError(401, 'unauthorized');
    const { id } = await params;
    if (!(await canHear(user.id, id))) return apiError(404, 'not found');
    const s = await state(id);
    if (!s) return apiError(404, 'not found');
    if (s.ready) {
      const res = await fileAudioResponse(s.mp3, req.headers.get('range'));
      if (res) return res;
    }
    if (s.generating || (await exists(partialAudioPath(s.mp3)))) return liveAudioResponse(s.mp3, async () => (await state(id))?.generating ?? false);
    return apiError(404, 'no recording of this version');
  }

  async function POST(_req: Request, { params }: Params) {
    const user = await requireApiAuth();
    if (!user) return apiError(401, 'unauthorized');
    const { id } = await params;
    if (!(await canHear(user.id, id))) return apiError(404, 'not found');
    const s = await state(id);
    if (!s) return apiError(404, 'not found');
    if (!speaksDraft(s.lang)) return apiError(422, 'Only English can be read aloud for now.');
    if (s.ready || s.generating) return Response.json({ status: s.ready ? 'ready' : 'generating', hash: s.hash });
    if (!(await hit(`transient-audio:${user.id}`, { limit: 60, windowSec: 60 * 60 }))) return apiError(429, 'Too many recordings asked for. Try again in an hour.');
    // The claim names this version; it lapses on its own if the worker never finishes.
    if (await redis().set(transientClaimKey(kind, id, s.hash), user.id, 'PX', AUDIO_CLAIM_STALE_MS, 'NX')) {
      await enqueueSpeech({ kind: 'transient', of: kind, id });
      await audit(user.id, kind === 'drafts' ? 'draft.audio' : 'chat.audio', `${kind === 'drafts' ? 'draft' : 'chat-message'}:${id}`);
    }
    return Response.json({ status: 'generating', hash: s.hash });
  }

  return { GET, POST };
}
