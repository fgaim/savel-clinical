-- One-time conversion of pre-E111 ids (cuid / URL-hash) to short base-62 ids.
--
-- Dry run (rolls back, prints what would change):
--   docker exec -i erena-postgres psql -U erenau -d erena_db -v ON_ERROR_STOP=1 < portal/scripts/shorten-ids.sql
-- Apply (stop portal and worker first, take a pg_dump):
--   docker exec -i erena-postgres psql -U erenau -d erena_db -v ON_ERROR_STOP=1 -v commit=1 < portal/scripts/shorten-ids.sql
--
-- Safe to re-run: only ids that still look like the old formats are converted.
--  1. Map every old id to a fresh short id (unique against the table and the map itself).
--  2. Update primary keys; foreign keys follow via ON UPDATE CASCADE.
--  3. Rewrite ids held as plain text everywhere else in erena's tables: audit targets and
--     payloads, publication/cluster/flag references, draft evidence, brief and article text,
--     the verdict_<publication id> knowledge documents. Old ids are random 25-char cuids or
--     16-hex hashes matched as whole tokens, so nothing else can be hit by accident.
--  File paths (snapshotPath, screenshotPath) are left alone: the files keep their names.

BEGIN;

CREATE TEMP TABLE id_map (tbl text NOT NULL, old text PRIMARY KEY, new text NOT NULL UNIQUE) ON COMMIT DROP;

DO $$
DECLARE
  spec record;
  r record;
  candidate text;
BEGIN
  FOR spec IN SELECT * FROM (VALUES
    ('Item', 6, '^[0-9a-f]{16}$'),
    ('Claim', 6, '^c[a-z0-9]{24}$'),
    ('Brief', 5, '^c[a-z0-9]{24}$'),
    ('Draft', 5, '^c[a-z0-9]{24}$'),
    ('Entity', 5, '^c[a-z0-9]{24}$'),
    ('KbDocument', 5, '^c[a-z0-9]{24}$'),
    ('Publication', 5, '^c[a-z0-9]{24}$'),
    ('CoordinationCluster', 5, '^c[a-z0-9]{24}$'),
    ('AccountFlag', 5, '^c[a-z0-9]{24}$'),
    ('WatchTopic', 5, '^c[a-z0-9]{24}$'),
    ('CommunityMember', 5, '^c[a-z0-9]{24}$'),
    ('EvalRun', 5, '^c[a-z0-9]{24}$')
  ) AS v(tbl, len, pat) LOOP
    FOR r IN EXECUTE format('SELECT id FROM %I WHERE id ~ %L', spec.tbl, spec.pat) LOOP
      LOOP
        candidate := erena_short_id(spec.tbl, spec.len); -- unique within the table
        EXIT WHEN NOT EXISTS (SELECT 1 FROM id_map WHERE new = candidate); -- and within this run
      END LOOP;
      INSERT INTO id_map VALUES (spec.tbl, r.id, candidate);
    END LOOP;
  END LOOP;
END $$;

SELECT tbl AS "table", count(*) AS "ids to convert", min(old) || ' → ' || min(new) AS "example" FROM id_map GROUP BY tbl ORDER BY tbl;

-- 2. Primary keys (cascades to every foreign key).
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT DISTINCT tbl FROM id_map LOOP
    EXECUTE format('UPDATE %I x SET id = m.new FROM id_map m WHERE m.tbl = %L AND x.id = m.old', t, t);
  END LOOP;
END $$;

-- 3. Ids held as plain text.
CREATE FUNCTION pg_temp.remap(s text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  tok text;
  repl text;
  out text := s;
BEGIN
  IF s IS NULL THEN RETURN NULL; END IF;
  FOR tok IN SELECT DISTINCT m[1] FROM regexp_matches(s, '(?<![0-9A-Za-z])(c[a-z0-9]{24}|[0-9a-f]{16})(?![0-9A-Za-z])', 'g') AS m LOOP
    SELECT new INTO repl FROM id_map WHERE old = tok;
    IF repl IS NOT NULL THEN out := replace(out, tok, repl); END IF;
  END LOOP;
  RETURN out;
END $$;

CREATE TEMP TABLE remap_log (tbl text, col text, rows integer) ON COMMIT DROP;

DO $$
DECLARE
  c record;
  expr text;
  n integer;
BEGIN
  FOR c IN
    SELECT table_name, column_name, data_type, udt_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'
      AND (data_type IN ('text', 'jsonb', 'json') OR udt_name = '_text')
      AND (table_name, column_name) NOT IN (('Item', 'snapshotPath'), ('Item', 'screenshotPath'))
  LOOP
    expr := CASE
      WHEN c.data_type = 'jsonb' THEN format('pg_temp.remap(%I::text)::jsonb', c.column_name)
      WHEN c.data_type = 'json' THEN format('pg_temp.remap(%I::text)::json', c.column_name)
      WHEN c.udt_name = '_text' THEN format('pg_temp.remap(%I::text)::text[]', c.column_name)
      ELSE format('pg_temp.remap(%I)', c.column_name) END;
    EXECUTE format('UPDATE %I SET %I = %s WHERE %I::text ~ %L AND %I::text IS DISTINCT FROM (%s)::text',
      c.table_name, c.column_name, expr, c.column_name, '(c[a-z0-9]{24}|[0-9a-f]{16})', c.column_name, expr);
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN INSERT INTO remap_log VALUES (c.table_name, c.column_name, n); END IF;
  END LOOP;
END $$;

SELECT tbl AS "table", col AS "text column", rows AS "rows rewritten" FROM remap_log ORDER BY 1, 2;

-- Nothing old may remain in the converted tables.
SELECT tbl AS "table", count(*) AS "old ids left" FROM (
  SELECT 'Item' AS tbl FROM "Item" WHERE id ~ '^[0-9a-f]{16}$'
  UNION ALL SELECT 'Claim' FROM "Claim" WHERE id ~ '^c[a-z0-9]{24}$'
  UNION ALL SELECT 'Brief' FROM "Brief" WHERE id ~ '^c[a-z0-9]{24}$'
  UNION ALL SELECT 'Draft' FROM "Draft" WHERE id ~ '^c[a-z0-9]{24}$'
  UNION ALL SELECT 'Entity' FROM "Entity" WHERE id ~ '^c[a-z0-9]{24}$'
) x GROUP BY tbl;

\if :{?commit}
COMMIT;
\echo 'Committed.'
\else
ROLLBACK;
\echo 'Dry run: rolled back. Re-run with -v commit=1 to apply.'
\endif
