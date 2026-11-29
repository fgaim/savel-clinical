-- Short base-62 IDs for every table that still used 25-character cuids (savel-core convention,
-- see short_id() in the init migration). People and credentials get 12 characters; high-volume
-- logs and derived records 10; per-patient outputs 8. Rows the cohort generator writes keep their
-- readable synthetic IDs (SYN-RA-0001-OBS-12); the defaults apply to rows entered in the Portal.

ALTER TABLE "User"                ALTER COLUMN "id" SET DEFAULT short_id('User'::text, 12);
ALTER TABLE "ApiToken"            ALTER COLUMN "id" SET DEFAULT short_id('ApiToken'::text, 12);
ALTER TABLE "AuthToken"           ALTER COLUMN "id" SET DEFAULT short_id('AuthToken'::text, 12);
ALTER TABLE "AuditLog"            ALTER COLUMN "id" SET DEFAULT short_id('AuditLog'::text, 10);
ALTER TABLE "LlmUsage"            ALTER COLUMN "id" SET DEFAULT short_id('LlmUsage'::text, 10);
ALTER TABLE "KbChunk"             ALTER COLUMN "id" SET DEFAULT short_id('KbChunk'::text, 10);
ALTER TABLE "ExtractedFact"       ALTER COLUMN "id" SET DEFAULT short_id('ExtractedFact'::text, 10);
ALTER TABLE "Encounter"           ALTER COLUMN "id" SET DEFAULT short_id('Encounter'::text, 10);
ALTER TABLE "Observation"         ALTER COLUMN "id" SET DEFAULT short_id('Observation'::text, 10);
ALTER TABLE "MedicationStatement" ALTER COLUMN "id" SET DEFAULT short_id('MedicationStatement'::text, 10);
ALTER TABLE "ClinicalNote"        ALTER COLUMN "id" SET DEFAULT short_id('ClinicalNote'::text, 10);
ALTER TABLE "PreVisitSummary"     ALTER COLUMN "id" SET DEFAULT short_id('PreVisitSummary'::text, 8);
ALTER TABLE "RiskPrediction"      ALTER COLUMN "id" SET DEFAULT short_id('RiskPrediction'::text, 8);

-- Re-key existing accounts once, before any real deployment. Foreign keys follow (ON UPDATE
-- CASCADE); columns that hold a user id without a foreign key, and audit targets and payloads that
-- name one, are updated with them. The old -> new map is kept in a final audit entry, so every
-- earlier reference stays traceable. Signed-in sessions carry the old id and must sign in again.
DO $$
DECLARE
  r record;
  nid text;
  m jsonb := '{}'::jsonb;
BEGIN
  FOR r IN SELECT id FROM "User" WHERE length(id) > 12 LOOP
    nid := short_id('User', 12);
    UPDATE "User" SET id = nid WHERE id = r.id;
    UPDATE "User" SET "invitedById" = nid WHERE "invitedById" = r.id;
    UPDATE "Setting" SET "updatedById" = nid WHERE "updatedById" = r.id;
    UPDATE "PromptOverride" SET "updatedById" = nid WHERE "updatedById" = r.id;
    UPDATE "KbDocument" SET "addedById" = nid WHERE "addedById" = r.id;
    UPDATE "EvalRun" SET "triggeredById" = nid WHERE "triggeredById" = r.id;
    UPDATE "AuditLog" SET target = replace(target, r.id, nid) WHERE target LIKE '%' || r.id || '%';
    UPDATE "AuditLog" SET payload = replace(payload::text, r.id, nid)::jsonb WHERE payload::text LIKE '%' || r.id || '%';
    UPDATE "Comment" SET body = replace(body, 'user:' || r.id, 'user:' || nid) WHERE body LIKE '%user:' || r.id || '%';
    UPDATE "Notification" SET href = replace(href, r.id, nid) WHERE href LIKE '%' || r.id || '%';
    m := m || jsonb_build_object(r.id, nid);
  END LOOP;
  IF m <> '{}'::jsonb THEN
    INSERT INTO "AuditLog" (id, action, target, payload)
    VALUES (short_id('AuditLog', 10), 'system.rekey', 'users:all', jsonb_build_object('reason', 'Short IDs: user ids re-keyed to 12 characters', 'map', m));
  END IF;
END $$;
