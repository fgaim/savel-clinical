-- CreateEnum
CREATE TYPE "NarrativeStatus" AS ENUM ('ACTIVE', 'NOT_NARRATIVE');

-- CreateTable
CREATE TABLE "Narrative" (
    "key" TEXT NOT NULL,
    "title" TEXT,
    "status" "NarrativeStatus" NOT NULL DEFAULT 'ACTIVE',
    "mergedInto" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Narrative_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "Narrative_status_idx" ON "Narrative"("status");

-- CreateIndex
CREATE INDEX "Narrative_mergedInto_idx" ON "Narrative"("mergedInto");

-- AddForeignKey
ALTER TABLE "Narrative" ADD CONSTRAINT "Narrative_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

