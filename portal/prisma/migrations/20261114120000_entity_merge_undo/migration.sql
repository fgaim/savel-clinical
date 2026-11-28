-- CreateTable
CREATE TABLE "EntityMerge" (
    "id" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceName" TEXT NOT NULL,
    "source" JSONB NOT NULL,
    "targetBefore" JSONB NOT NULL,
    "targetEditedAt" TIMESTAMP(3) NOT NULL,
    "addedAliases" TEXT[],
    "addedNotSameAs" TEXT[],
    "itemIds" TEXT[],
    "accountIds" TEXT[],
    "attributeIds" TEXT[],
    "flagIds" TEXT[],
    "mergedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    "undoneById" TEXT,

    CONSTRAINT "EntityMerge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EntityMerge_targetId_createdAt_idx" ON "EntityMerge"("targetId", "createdAt");

