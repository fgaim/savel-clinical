CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('OPEN', 'REBUTTED', 'MONITORING', 'DISMISSED');

-- CreateTable
CREATE TABLE "Claim" (
    "id" TEXT NOT NULL,
    "canonicalText" TEXT NOT NULL,
    "storyKey" TEXT,
    "veracity" "Veracity",
    "veracitySetById" TEXT,
    "status" "ClaimStatus" NOT NULL DEFAULT 'OPEN',
    "occurrenceCount" INTEGER NOT NULL DEFAULT 0,
    "sourceCount" INTEGER NOT NULL DEFAULT 0,
    "firstSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Claim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimOccurrence" (
    "claimId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "similarity" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimOccurrence_pkey" PRIMARY KEY ("claimId","itemId")
);

-- CreateIndex
CREATE INDEX "Claim_lastSeen_idx" ON "Claim"("lastSeen");

-- CreateIndex
CREATE INDEX "Claim_storyKey_idx" ON "Claim"("storyKey");

-- CreateIndex
CREATE INDEX "ClaimOccurrence_itemId_idx" ON "ClaimOccurrence"("itemId");

-- AddForeignKey
ALTER TABLE "ClaimOccurrence" ADD CONSTRAINT "ClaimOccurrence_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimOccurrence" ADD CONSTRAINT "ClaimOccurrence_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Trigram index for claim matching (lib/pipeline/claims.ts).
CREATE INDEX "Claim_canonicalText_trgm_idx" ON "Claim" USING GIN ("canonicalText" gin_trgm_ops);
