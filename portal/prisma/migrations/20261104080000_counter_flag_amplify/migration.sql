-- Counter / Flag / Amplify replace Rebut / Report / Push / Research.
-- Research items become Counter: the "needs fact-check" state is shown from their veracity.
ALTER TYPE "Action" RENAME TO "Action_old";
CREATE TYPE "Action" AS ENUM ('COUNTER', 'FLAG', 'AMPLIFY', 'NO_ACTION');

ALTER TABLE "Item"
  ALTER COLUMN "action" TYPE "Action" USING (
    CASE "action"::text WHEN 'REBUT' THEN 'COUNTER' WHEN 'RESEARCH' THEN 'COUNTER' WHEN 'REPORT' THEN 'FLAG' WHEN 'PUSH' THEN 'AMPLIFY' ELSE "action"::text END
  )::"Action",
  ALTER COLUMN "finalAction" TYPE "Action" USING (
    CASE "finalAction"::text WHEN 'REBUT' THEN 'COUNTER' WHEN 'RESEARCH' THEN 'COUNTER' WHEN 'REPORT' THEN 'FLAG' WHEN 'PUSH' THEN 'AMPLIFY' ELSE "finalAction"::text END
  )::"Action";

DROP TYPE "Action_old";

UPDATE "AccountFlag" SET criterion = 'flags>=3/30d' WHERE criterion = 'reports>=3/30d';
UPDATE "AccountFlag" SET criterion = 'counters>=5/30d' WHERE criterion = 'rebuts>=5/30d';
