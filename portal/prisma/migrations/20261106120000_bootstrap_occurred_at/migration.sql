-- CreateEnum
CREATE TYPE "BootstrapStatus" AS ENUM ('QUEUED', 'COLLECTING', 'TRIAGING', 'ENRICHING', 'DONE', 'FAILED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "bootstrapRunId" TEXT,
ADD COLUMN     "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Brief" ADD COLUMN     "archive" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "BootstrapRun" (
    "id" TEXT NOT NULL DEFAULT erena_short_id('BootstrapRun'::text, 5),
    "status" "BootstrapStatus" NOT NULL DEFAULT 'QUEUED',
    "dryRun" BOOLEAN NOT NULL DEFAULT false,
    "since" TIMESTAMP(3) NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "sourceIds" TEXT[],
    "stats" JSONB NOT NULL DEFAULT '{}',
    "error" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "BootstrapRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BootstrapRun_createdAt_idx" ON "BootstrapRun"("createdAt");

-- CreateIndex
CREATE INDEX "Item_occurredAt_idx" ON "Item"("occurredAt");

-- CreateIndex
CREATE INDEX "Item_bootstrapRunId_status_idx" ON "Item"("bootstrapRunId", "status");

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_bootstrapRunId_fkey" FOREIGN KEY ("bootstrapRunId") REFERENCES "BootstrapRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BootstrapRun" ADD CONSTRAINT "BootstrapRun_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill: the same rule as lib/occurred.ts. A publication date is used when it is plausible
-- (from 2000 on, and no more than a day after collection; clock skew is clamped to the
-- collection time); otherwise the collection time stands in.
UPDATE "Item" SET "occurredAt" = CASE
  WHEN "publishedAt" IS NOT NULL AND "publishedAt" >= TIMESTAMP '2000-01-01' AND "publishedAt" <= "collectedAt" + INTERVAL '1 day'
    THEN LEAST("publishedAt", "collectedAt")
  ELSE "collectedAt"
END;
