-- AlterTable
ALTER TABLE "Entity" ADD COLUMN     "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "editedById" TEXT,
ADD COLUMN     "notSameAs" TEXT[] DEFAULT ARRAY[]::TEXT[];


-- Matching uses lower-cased names: seed each actor's aliases with its current name.
UPDATE "Entity" SET "aliases" = ARRAY[lower(btrim("displayName"))] WHERE "aliases" = '{}';
CREATE INDEX IF NOT EXISTS "Entity_aliases_idx" ON "Entity" USING GIN ("aliases");
