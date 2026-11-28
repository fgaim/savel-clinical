-- CreateEnum
CREATE TYPE "DraftStatus" AS ENUM ('DRAFT', 'APPROVED', 'USED', 'DISCARDED');

-- AlterTable
ALTER TABLE "Draft" ADD COLUMN     "evidence" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "status" "DraftStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updatedById" TEXT,
ADD COLUMN     "usedUrl" TEXT,
ADD COLUMN     "verifierReport" JSONB;

-- CreateIndex
CREATE INDEX "Draft_itemId_idx" ON "Draft"("itemId");

-- CreateIndex
CREATE INDEX "Draft_status_idx" ON "Draft"("status");

