-- CreateEnum
CREATE TYPE "ResponseKind" AS ENUM ('REPLY', 'POST', 'REPORT', 'SHARE', 'TRANSLATION', 'OTHER');

-- AlterEnum
ALTER TYPE "DraftKind" ADD VALUE 'SHARE_POST';

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "closedById" TEXT;

-- CreateTable
CREATE TABLE "ItemVote" (
    "itemId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemVote_pkey" PRIMARY KEY ("itemId","userId")
);

-- CreateTable
CREATE TABLE "ItemResponse" (
    "id" TEXT NOT NULL DEFAULT erena_short_id('ItemResponse'::text, 6),
    "itemId" TEXT NOT NULL,
    "userId" TEXT,
    "kind" "ResponseKind" NOT NULL,
    "url" TEXT,
    "note" TEXT,
    "draftId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemResponse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ItemResponse_itemId_idx" ON "ItemResponse"("itemId");

-- CreateIndex
CREATE INDEX "ItemResponse_userId_idx" ON "ItemResponse"("userId");

-- CreateIndex
CREATE INDEX "Item_closedAt_idx" ON "Item"("closedAt");

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemVote" ADD CONSTRAINT "ItemVote_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemVote" ADD CONSTRAINT "ItemVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemResponse" ADD CONSTRAINT "ItemResponse_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemResponse" ADD CONSTRAINT "ItemResponse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill: every draft already marked posted is one member's response.
INSERT INTO "ItemResponse" ("itemId", "userId", "kind", "url", "draftId", "createdAt")
SELECT d."itemId", u."id",
       (CASE COALESCE(i."finalAction", i."action") WHEN 'FLAG' THEN 'REPORT' WHEN 'AMPLIFY' THEN 'SHARE' ELSE 'REPLY' END)::"ResponseKind",
       d."usedUrl", d."id", d."updatedAt"
FROM "Draft" d
JOIN "Item" i ON i."id" = d."itemId"
LEFT JOIN "User" u ON u."id" = d."updatedById"
WHERE d."status" = 'USED'
  AND NOT EXISTS (SELECT 1 FROM "ItemResponse" r WHERE r."draftId" = d."id");

-- Backfill: items an editor ignored are closed.
UPDATE "Item" SET "closedAt" = COALESCE("reviewedAt", "collectedAt"), "closedById" = "reviewedById"
WHERE "closedAt" IS NULL AND "reviewStatus" = 'REJECTED' AND "finalAction" = 'NO_ACTION'
  AND "action" IN ('COUNTER', 'FLAG', 'AMPLIFY');
