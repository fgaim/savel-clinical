-- Comments are never routed to Amplify (route(), E174): an anonymous comment under someone else's
-- post has no reach of its own. Unreviewed comments already waiting in Amplify are closed the way
-- triage closes a NO_ACTION item; an editor's own decision (finalAction) is left alone.
-- Re-runnable: a second run finds none.
INSERT INTO "AuditLog" (id, "actorId", action, target, payload)
SELECT gen_random_uuid()::text, NULL, 'item.reroute', 'item:' || id, jsonb_build_object('from', 'AMPLIFY', 'to', 'NO_ACTION', 'why', 'comment', 'via', 'migration 20261117030000_comments_not_amplified')
FROM "Item"
WHERE "parentUrl" IS NOT NULL AND action = 'AMPLIFY' AND "finalAction" IS NULL AND "reviewStatus" = 'PENDING';

UPDATE "Item" SET action = 'NO_ACTION', "reviewStatus" = 'ACCEPTED'
WHERE "parentUrl" IS NOT NULL AND action = 'AMPLIFY' AND "finalAction" IS NULL AND "reviewStatus" = 'PENDING';
