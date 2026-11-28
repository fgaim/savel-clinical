-- CreateTable
CREATE TABLE "UrlAlias" (
    "alias" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UrlAlias_pkey" PRIMARY KEY ("alias")
);

-- CreateIndex
CREATE INDEX "UrlAlias_itemId_idx" ON "UrlAlias"("itemId");

-- AddForeignKey
ALTER TABLE "UrlAlias" ADD CONSTRAINT "UrlAlias_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

