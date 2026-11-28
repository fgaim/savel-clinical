-- AlterTable
ALTER TABLE "Entity" ADD COLUMN     "postStance" "Stance",
ADD COLUMN     "postStanceAt" TIMESTAMP(3),
ADD COLUMN     "postStanceCounts" JSONB,
ADD COLUMN     "stance" "Stance",
ADD COLUMN     "stanceAt" TIMESTAMP(3),
ADD COLUMN     "stanceById" TEXT,
ADD COLUMN     "stanceReason" TEXT;

-- CreateIndex
CREATE INDEX "Entity_stance_idx" ON "Entity"("stance");

-- CreateIndex
CREATE INDEX "Entity_postStance_idx" ON "Entity"("postStance");

