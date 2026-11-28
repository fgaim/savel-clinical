-- One address per X post (lib/ids.ts canonicalUrl): "/photo/1", "/video/1", "?lang=bg" and the
-- like are views of the same post, and handles are not case-sensitive. Items stored under two
-- such addresses are merged into the one collected first: everything attached to the copy (drafts,
-- responses, comments, fact-checks, claims, bookmarks, votes, assignees, publications) moves to it,
-- the copy's source joins its "also seen in", and the copy is removed. Then every X post link is
-- stored in the new form. Re-runnable: a second run finds nothing to merge or rewrite.

DROP TABLE IF EXISTS x_norm, x_dup;

CREATE TEMP TABLE x_norm AS
SELECT id, "collectedAt",
  'https://x.com/' || lower(substring("canonicalUrl" from '^https://x\.com/([^/?#]+)/status/[0-9]+'))
    || '/status/' || substring("canonicalUrl" from '^https://x\.com/[^/?#]+/status/([0-9]+)') AS url
FROM "Item"
WHERE "canonicalUrl" ~ '^https://x\.com/[^/?#]+/status/[0-9]+';

CREATE TEMP TABLE x_dup AS
SELECT id AS dup, keep, url FROM (
  SELECT id, url, first_value(id) OVER (PARTITION BY url ORDER BY "collectedAt", id) AS keep FROM x_norm
) t
WHERE id <> keep;

-- Rows keyed by (item, user): move unless the kept item already has that user's row.
UPDATE "ItemBookmark" b SET "itemId" = x.keep FROM x_dup x
  WHERE b."itemId" = x.dup AND NOT EXISTS (SELECT 1 FROM "ItemBookmark" o WHERE o."itemId" = x.keep AND o."userId" = b."userId");
UPDATE "ItemVote" v SET "itemId" = x.keep FROM x_dup x
  WHERE v."itemId" = x.dup AND NOT EXISTS (SELECT 1 FROM "ItemVote" o WHERE o."itemId" = x.keep AND o."userId" = v."userId");
UPDATE "ItemAssignee" a SET "itemId" = x.keep FROM x_dup x
  WHERE a."itemId" = x.dup AND NOT EXISTS (SELECT 1 FROM "ItemAssignee" o WHERE o."itemId" = x.keep AND o."userId" = a."userId");
UPDATE "ClaimOccurrence" c SET "itemId" = x.keep FROM x_dup x
  WHERE c."itemId" = x.dup AND NOT EXISTS (SELECT 1 FROM "ClaimOccurrence" o WHERE o."itemId" = x.keep AND o."claimId" = c."claimId");

-- Everything else moves as is.
UPDATE "Draft" d SET "itemId" = x.keep FROM x_dup x WHERE d."itemId" = x.dup;
UPDATE "ItemResponse" r SET "itemId" = x.keep FROM x_dup x WHERE r."itemId" = x.dup;
UPDATE "Comment" c SET "itemId" = x.keep FROM x_dup x WHERE c."itemId" = x.dup;
UPDATE "FactCheck" f SET "itemId" = x.keep FROM x_dup x WHERE f."itemId" = x.dup;
UPDATE "Publication" p SET "itemId" = x.keep FROM x_dup x WHERE p."itemId" = x.dup;

-- The copy's source (and the sources it was also seen in) now count for the kept item.
UPDATE "Item" k SET "alsoSeenIn" = (
  SELECT coalesce(array_agg(DISTINCT s), '{}') FROM (
    SELECT unnest(k."alsoSeenIn") AS s
    UNION SELECT d."sourceId" FROM x_dup x JOIN "Item" d ON d.id = x.dup WHERE x.keep = k.id AND d."sourceId" IS NOT NULL
    UNION SELECT unnest(d."alsoSeenIn") FROM x_dup x JOIN "Item" d ON d.id = x.dup WHERE x.keep = k.id
  ) all_sources WHERE s IS NOT NULL AND s IS DISTINCT FROM k."sourceId"
)
WHERE k.id IN (SELECT keep FROM x_dup);

INSERT INTO "AuditLog" (id, "actorId", action, target, payload)
SELECT gen_random_uuid()::text, NULL, 'item.dedupe', 'item:' || x.keep, jsonb_build_object('removed', x.dup, 'url', x.url, 'via', 'migration 20261117020000_x_post_urls')
FROM x_dup x;

DELETE FROM "Item" WHERE id IN (SELECT dup FROM x_dup);

UPDATE "Item" i SET "canonicalUrl" = n.url FROM x_norm n
WHERE i.id = n.id AND i."canonicalUrl" <> n.url;

DROP TABLE x_norm, x_dup;
