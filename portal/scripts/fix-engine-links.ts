/**
 * Repair posts stored with a search engine's host-less redirect link ("http:///go/v1/…", Brave via
 * SearXNG) instead of the article's address. The collector now resolves these as it collects; this
 * fixes the ones stored before. Dry run by default: prints what it would change. `--apply` gives
 * the item the article's address, or, when the article is already stored, merges the copy into it
 * as migration 20261117020000_x_post_urls merged X posts (everything attached moves, the copy's
 * source joins "also seen in", the copy is removed, audit item.dedupe). Briefs then link to the article.
 *
 *   docker exec -w /app erena-worker bun run scripts/fix-engine-links.ts [--apply]
 */
import { prisma } from '@/lib/prisma';
import { canonicalUrl } from '@/lib/ids';
import { audit } from '@/lib/audit';

const apply = process.argv.includes('--apply');
const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36', Accept: 'text/html' };
const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** The article behind Brave's link: its redirect, or the destination its "Check this link" page names. */
async function resolve(url: string): Promise<string | null> {
  const res = await fetch(`https://search.brave.com${url.replace(/^https?:\/\//, '')}`, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok) return null;
  let target = res.url;
  if (/(^|\.)brave\.com$/.test(new URL(target).hostname)) target = unescape((await res.text()).match(/<a[^>]*class="destination[^"]*"[^>]*href="([^"]+)"/)?.[1] ?? '');
  try {
    const u = new URL(target);
    return /^https?:$/.test(u.protocol) && u.hostname && !/(^|\.)brave\.com$/.test(u.hostname) ? target : null;
  } catch {
    return null;
  }
}

/** Merge item `dup` into `keep`, in one transaction. */
async function merge(dup: string, keep: string, url: string) {
  await prisma.$transaction(async (tx) => {
    const q = (sql: string) => tx.$executeRawUnsafe(sql, dup, keep);
    // Rows keyed by (item, user or claim): move unless the kept item already has one.
    await q(`UPDATE "ItemBookmark" b SET "itemId" = $2 WHERE b."itemId" = $1 AND NOT EXISTS (SELECT 1 FROM "ItemBookmark" o WHERE o."itemId" = $2 AND o."userId" = b."userId")`);
    await q(`UPDATE "ItemVote" v SET "itemId" = $2 WHERE v."itemId" = $1 AND NOT EXISTS (SELECT 1 FROM "ItemVote" o WHERE o."itemId" = $2 AND o."userId" = v."userId")`);
    await q(`UPDATE "ItemAssignee" a SET "itemId" = $2 WHERE a."itemId" = $1 AND NOT EXISTS (SELECT 1 FROM "ItemAssignee" o WHERE o."itemId" = $2 AND o."userId" = a."userId")`);
    await q(`UPDATE "ClaimOccurrence" c SET "itemId" = $2 WHERE c."itemId" = $1 AND NOT EXISTS (SELECT 1 FROM "ClaimOccurrence" o WHERE o."itemId" = $2 AND o."claimId" = c."claimId")`);
    for (const t of ['Draft', 'ItemResponse', 'Comment', 'FactCheck', 'Publication', 'UrlAlias']) await q(`UPDATE "${t}" SET "itemId" = $2 WHERE "itemId" = $1`);
    await q(`UPDATE "CoordinationCluster" SET "itemIds" = array_remove(array_replace("itemIds", $1, $2), NULL) WHERE $1 = ANY("itemIds")`);
    await q(`UPDATE "Item" k SET "alsoSeenIn" = (SELECT coalesce(array_agg(DISTINCT s), '{}') FROM (SELECT unnest(k."alsoSeenIn") AS s UNION SELECT d."sourceId" FROM "Item" d WHERE d.id = $1 UNION SELECT unnest(d."alsoSeenIn") FROM "Item" d WHERE d.id = $1) x WHERE s IS NOT NULL AND s IS DISTINCT FROM k."sourceId") WHERE k.id = $2`);
    await tx.item.delete({ where: { id: dup } });
  });
  await audit(null, 'item.dedupe', `item:${keep}`, { removed: dup, url, via: 'scripts/fix-engine-links.ts' });
}

const items = await prisma.item.findMany({ where: { url: { startsWith: 'http:///' } }, select: { id: true, url: true, title: true } });
console.log(`${items.length} posts with a host-less address${apply ? '' : ' (dry run: --apply to change them)'}`);
let fixed = 0, duplicate = 0, failed = 0, briefLinks = 0;
for (const it of items) {
  const target = await resolve(it.url);
  if (!target) { failed++; console.log(`  ✗ ${it.id} could not be resolved · ${it.title.slice(0, 60)}`); continue; }
  const canonical = canonicalUrl(target);
  const other = await prisma.item.findUnique({ where: { canonicalUrl: canonical }, select: { id: true } });
  const briefs = await prisma.brief.findMany({ where: { markdown: { contains: it.url } }, select: { id: true, markdown: true } });
  console.log(`  ${other ? '=' : '→'} ${it.id} ${target}${other ? ` (merge into ${other.id})` : ''}${briefs.length ? ` · cited in ${briefs.map((b) => b.id).join(', ')}` : ''}`);
  if (other) duplicate++; else fixed++;
  briefLinks += briefs.length;
  if (!apply) continue;
  if (other) await merge(it.id, other.id, target);
  else {
    await prisma.item.update({ where: { id: it.id }, data: { url: target, canonicalUrl: canonical } });
    await audit(null, 'item.url_fix', `item:${it.id}`, { from: it.url, to: target, via: 'scripts/fix-engine-links.ts' });
  }
  // Briefs link to the article either way.
  for (const b of briefs) await prisma.brief.update({ where: { id: b.id }, data: { markdown: b.markdown.split(it.url).join(target) } });
}
console.log(`new address ${fixed}, merged ${duplicate}, unresolved ${failed}, brief links ${briefLinks}`);
await prisma.$disconnect();
