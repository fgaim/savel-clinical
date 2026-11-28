-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "FindingStatus" AS ENUM ('OPEN', 'APPLIED', 'KEPT');

-- AlterTable
ALTER TABLE "Entity" ADD COLUMN     "scanKeptAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Narrative" ADD COLUMN     "notSameAs" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "scanKeptAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ScanRun" (
    "id" TEXT NOT NULL DEFAULT erena_short_id('ScanRun'::text, 5),
    "scope" TEXT NOT NULL,
    "status" "ScanStatus" NOT NULL DEFAULT 'RUNNING',
    "checked" INTEGER NOT NULL DEFAULT 0,
    "found" INTEGER NOT NULL DEFAULT 0,
    "model" TEXT,
    "error" TEXT,
    "startedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ScanRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScanFinding" (
    "id" TEXT NOT NULL DEFAULT erena_short_id('ScanFinding'::text, 6),
    "runId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subjects" TEXT[],
    "suggestion" TEXT,
    "reason" TEXT NOT NULL,
    "status" "FindingStatus" NOT NULL DEFAULT 'OPEN',
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScanFinding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScanRun_scope_createdAt_idx" ON "ScanRun"("scope", "createdAt");

-- CreateIndex
CREATE INDEX "ScanFinding_scope_status_idx" ON "ScanFinding"("scope", "status");

-- AddForeignKey
ALTER TABLE "ScanRun" ADD CONSTRAINT "ScanRun_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScanFinding" ADD CONSTRAINT "ScanFinding_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ScanRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

