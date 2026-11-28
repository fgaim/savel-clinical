-- AlterTable
ALTER TABLE "Source" ADD COLUMN     "entityId" TEXT;

-- AlterTable
ALTER TABLE "EntityMerge" ADD COLUMN     "sourceIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE INDEX "Source_entityId_idx" ON "Source"("entityId");

-- AddForeignKey
ALTER TABLE "Source" ADD CONSTRAINT "Source_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

