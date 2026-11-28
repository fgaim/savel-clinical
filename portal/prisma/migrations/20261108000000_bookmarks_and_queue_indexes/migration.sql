-- CreateTable
CREATE TABLE "ItemBookmark" (
    "itemId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemBookmark_pkey" PRIMARY KEY ("itemId","userId")
);

-- CreateIndex
CREATE INDEX "ItemBookmark_userId_createdAt_idx" ON "ItemBookmark"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Item_status_closedAt_occurredAt_idx" ON "Item"("status", "closedAt", "occurredAt");

-- CreateIndex
CREATE INDEX "Item_finalAction_status_closedAt_idx" ON "Item"("finalAction", "status", "closedAt");

-- CreateIndex
CREATE INDEX "Item_relevance_occurredAt_idx" ON "Item"("relevance", "occurredAt");

-- AddForeignKey
ALTER TABLE "ItemBookmark" ADD CONSTRAINT "ItemBookmark_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemBookmark" ADD CONSTRAINT "ItemBookmark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
