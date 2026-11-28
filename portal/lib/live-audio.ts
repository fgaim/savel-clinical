/**
 * Serving brief recordings (E185), adapted from savel-core's live-audio (T1063 there).
 *
 * A finished recording is a file served with Range support, so the player can seek. One still
 * being made is streamed as its partial file grows, from the first byte, and ends when the job
 * does: the first listener hears the brief within seconds instead of after the whole recording.
 * The reader holds the partial file open, so the job's rename into place does not interrupt it.
 */
import fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { AUDIO_CLAIM_STALE_MS, partialAudioPath } from '@/lib/speech';

const POLL_MS = 300;
const STATUS_EVERY_MS = 2000;
const CHUNK_BYTES = 64 * 1024;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const openIfExists = (file: string) => fs.open(file, 'r').catch(() => null);

/** The recording at `mp3Path` while it is made; `stillGenerating` is asked every couple of seconds. */
export function liveAudioResponse(mp3Path: string, stillGenerating: () => Promise<boolean>): Response {
  const partPath = partialAudioPath(mp3Path);
  const deadline = Date.now() + AUDIO_CLAIM_STALE_MS;
  let file: FileHandle | null = null;
  let lastCheck = Date.now();
  let generating = true;
  let closed = false;
  const close = async () => { closed = true; await file?.close().catch(() => {}); file = null; };
  const refresh = async () => {
    if (Date.now() - lastCheck < STATUS_EVERY_MS) return;
    lastCheck = Date.now();
    generating = await stillGenerating().catch(() => generating);
  };

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (!closed && Date.now() < deadline) {
        if (!file) {
          // The partial file, or the finished one when the job completed before we opened it
          file = (await openIfExists(partPath)) ?? (generating ? null : await openIfExists(mp3Path));
          if (!file) {
            if (!generating) break;
            await sleep(POLL_MS);
            await refresh();
            continue;
          }
        }
        const buffer = new Uint8Array(CHUNK_BYTES);
        const { bytesRead } = await file.read(buffer, 0, CHUNK_BYTES, null);
        if (bytesRead > 0) { controller.enqueue(buffer.subarray(0, bytesRead)); return; }
        if (!generating) break; // at the end of what was written, and nothing more is coming
        await sleep(POLL_MS);
        await refresh();
      }
      await close();
      controller.close();
    },
    async cancel() { await close(); },
  });
  return new Response(stream, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
}

/** A finished recording, honouring a single byte range so the player can seek. */
export async function fileAudioResponse(mp3Path: string, range: string | null, cacheControl = 'private, max-age=86400'): Promise<Response | null> {
  const stat = await fs.stat(mp3Path).catch(() => null);
  if (!stat) return null;
  const size = stat.size;
  const headers: Record<string, string> = { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Cache-Control': cacheControl };
  const m = range?.match(/^bytes=(\d*)-(\d*)$/);
  let start = 0;
  let end = size - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), size - 1); }
    else start = Math.max(0, size - Number(m[2])); // the last N bytes
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const file = await fs.open(mp3Path, 'r');
  const length = end - start + 1;
  let pos = start;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const want = Math.min(CHUNK_BYTES, end + 1 - pos);
      if (want <= 0) { await file.close(); controller.close(); return; }
      const buffer = new Uint8Array(want);
      const { bytesRead } = await file.read(buffer, 0, want, pos);
      if (!bytesRead) { await file.close(); controller.close(); return; }
      pos += bytesRead;
      controller.enqueue(buffer.subarray(0, bytesRead));
    },
    async cancel() { await file.close(); },
  });
  const partial = !!m && (m[1] !== '' || m[2] !== '');
  return new Response(stream, {
    status: partial ? 206 : 200,
    headers: { ...headers, 'Content-Length': String(length), ...(partial ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) },
  });
}
