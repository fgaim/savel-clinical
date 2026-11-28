/**
 * Browser-extension capture. Authenticated with a personal API token (Settings), not a session.
 * The analyst is viewing the post: we store what they see (text, visible replies, screenshot).
 */
import { z } from 'zod';
import { apiError } from '@/lib/api-error';
import { userForRequest } from '@/lib/api-tokens';
import { prisma } from '@/lib/prisma';
import { config } from '@/lib/config';
import { audit } from '@/lib/audit';
import { ingest, itemIdForUrl } from '@/lib/pipeline/ingest';
import { enqueueTriage } from '@/lib/queue';
import { RATE_LIMITS, hit } from '@/lib/rate-limit';

const Body = z.object({
  url: z.url(),
  title: z.string().max(500).default(''),
  text: z.string().max(50_000).default(''),
  author: z.string().max(200).optional(),
  note: z.string().max(1000).optional(),
  screenshot: z.string().max(20_000_000).optional(), // data URL
});

function platformOf(url: string): string {
  const host = new URL(url).hostname.replace(/^(www\.|m\.|mobile\.)/, '');
  const map: [string, string][] = [['x.com', 'x'], ['twitter.com', 'x'], ['facebook.com', 'facebook'], ['tiktok.com', 'tiktok'], ['youtube.com', 'youtube'], ['reddit.com', 'reddit'], ['t.me', 'telegram'], ['instagram.com', 'instagram'], ['wikipedia.org', 'wikipedia']];
  return map.find(([k]) => host === k || host.endsWith(`.${k}`))?.[1] ?? 'web';
}

export async function POST(req: Request) {
  const user = await userForRequest(req);
  if (!user) return apiError(401, 'invalid or missing API token');
  if (!(await hit(`capture:${user.id}`, RATE_LIMITS.capture))) return apiError(429, 'capture rate limit reached; try again later');
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid body', { issues: parsed.error.issues.slice(0, 5) });
  const b = parsed.data;
  if (!b.text.trim() && !b.title.trim()) return apiError(400, 'nothing to capture: select text or open a post');

  const [created] = await ingest([{ url: b.url, title: b.title || b.text.slice(0, 120), text: b.text, author_name: b.author, platform: platformOf(b.url) }], { capturedById: user.id, note: b.note });
  const id = created ?? (await itemIdForUrl(b.url));
  if (!id) return apiError(500, 'item could not be stored');
  if (b.screenshot) {
    const res = await fetch(`${config.collectorUrl()}/screenshot`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: id, png_base64: b.screenshot }) }).then((r) => r.json()).catch(() => ({})) as { path?: string };
    if (res.path) await prisma.item.update({ where: { id }, data: { screenshotPath: res.path } });
  }
  if (created) await enqueueTriage({ itemIds: [created] });
  await audit(user.id, 'item.capture', `item:${id}`, { url: b.url, via: 'extension' });
  return Response.json({ id, url: `${config.appUrl()}/items/${id}`, created: !!created });
}
