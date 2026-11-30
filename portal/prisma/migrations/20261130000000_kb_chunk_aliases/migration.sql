-- Earlier passage IDs a passage answers for, so citation links survive a re-ingest that moves passage boundaries.
ALTER TABLE "KbChunk" ADD COLUMN "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "KbChunk_aliases_idx" ON "KbChunk" USING GIN ("aliases");
