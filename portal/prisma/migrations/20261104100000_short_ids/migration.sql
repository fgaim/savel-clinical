-- Short base-62 IDs (savel-core convention) for every record that appears in a URL.
-- New rows get a short id from the column default; existing rows keep their ids, so
-- every link already shared keeps working. Items dedupe on "canonicalUrl" (unique).
--
-- Random bytes come from gen_random_uuid() (built in, cryptographically random), skipping
-- the fixed version/variant bytes and rejecting values >= 248 so the alphabet stays uniform.
-- The existence check makes collisions a retry, not an error; after 10 tries the id grows
-- by one character.
CREATE OR REPLACE FUNCTION erena_short_id(tbl text, len integer) RETURNS text
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  alphabet constant text := '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  target integer;
  candidate text;
  pool bytea;
  b integer;
  taken boolean;
BEGIN
  FOR attempt IN 1..20 LOOP
    target := len + attempt / 10;
    candidate := '';
    WHILE length(candidate) < target LOOP
      pool := uuid_send(gen_random_uuid());
      FOR i IN 0..15 LOOP
        CONTINUE WHEN i IN (6, 8);
        b := get_byte(pool, i);
        CONTINUE WHEN b >= 248;
        candidate := candidate || substr(alphabet, 1 + b % 62, 1);
        EXIT WHEN length(candidate) >= target;
      END LOOP;
    END LOOP;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id = $1)', tbl) INTO taken USING candidate;
    IF NOT taken THEN
      RETURN candidate;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'erena_short_id: no free id in % after 20 attempts', tbl;
END $$;

-- AlterTable
ALTER TABLE "Item" ALTER COLUMN "id" SET DEFAULT erena_short_id('Item', 6);

-- AlterTable
ALTER TABLE "Entity" ALTER COLUMN "id" SET DEFAULT erena_short_id('Entity', 5);

-- AlterTable
ALTER TABLE "Draft" ALTER COLUMN "id" SET DEFAULT erena_short_id('Draft', 5);

-- AlterTable
ALTER TABLE "Brief" ALTER COLUMN "id" SET DEFAULT erena_short_id('Brief', 5);

-- AlterTable
ALTER TABLE "KbDocument" ALTER COLUMN "id" SET DEFAULT erena_short_id('KbDocument', 5);

-- AlterTable
ALTER TABLE "Claim" ALTER COLUMN "id" SET DEFAULT erena_short_id('Claim', 6);

-- AlterTable
ALTER TABLE "WatchTopic" ALTER COLUMN "id" SET DEFAULT erena_short_id('WatchTopic', 5);

-- AlterTable
ALTER TABLE "EvalRun" ALTER COLUMN "id" SET DEFAULT erena_short_id('EvalRun', 5);

-- AlterTable
ALTER TABLE "Publication" ALTER COLUMN "id" SET DEFAULT erena_short_id('Publication', 5);

-- AlterTable
ALTER TABLE "CoordinationCluster" ALTER COLUMN "id" SET DEFAULT erena_short_id('CoordinationCluster', 5);

-- AlterTable
ALTER TABLE "AccountFlag" ALTER COLUMN "id" SET DEFAULT erena_short_id('AccountFlag', 5);

-- AlterTable
ALTER TABLE "CommunityMember" ALTER COLUMN "id" SET DEFAULT erena_short_id('CommunityMember', 5);

