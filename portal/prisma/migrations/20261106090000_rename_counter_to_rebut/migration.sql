-- The "Counter" call for action is now "Rebut" (Action.COUNTER -> Action.REBUT).
-- Renaming the enum value keeps every row (Item.action, Item.finalAction) as it is; prisma
-- migrate diff would instead drop and recreate the type. Every step is a no-op when re-run.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'Action' AND e.enumlabel = 'COUNTER') THEN
    ALTER TYPE "Action" RENAME VALUE 'COUNTER' TO 'REBUT';
  END IF;
END $$;

-- Stored references that the app reads back.
UPDATE "AccountFlag" SET "criterion" = 'rebuts>=5/30d' WHERE "criterion" = 'counters>=5/30d';

-- Evaluation history: per-action and per-slice keys, so earlier runs line up with new ones.
UPDATE "EvalRun"
SET "metrics" = replace(replace("metrics"::text, '"COUNTER"', '"REBUT"'), '"counter":', '"rebut":')::jsonb
WHERE "metrics"::text LIKE '%"COUNTER"%' OR "metrics"::text LIKE '%"counter":%';

-- Section headings of briefs already written. The audit log is left as recorded.
UPDATE "Brief"
SET "markdown" = replace(replace("markdown", E'\n## Counter: false or misleading claims', E'\n## Rebut: false or misleading claims'), E'\n## Counter, needs fact-check first', E'\n## Rebut, needs fact-check first')
WHERE "markdown" LIKE '%## Counter%';

UPDATE "EvalRun"
SET "report" = replace(replace(regexp_replace("report", '\mCOUNTER\M', 'REBUT', 'g'), '| counter |', '| rebut |'), 'routed to Counter/Flag', 'routed to Rebut/Flag')
WHERE "report" ~ '\mCOUNTER\M|\| counter \||Counter/Flag';
