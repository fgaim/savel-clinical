-- CreateEnum
CREATE TYPE "ReviewState" AS ENUM ('PROPOSED', 'CONFIRMED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "FlagStatus" AS ENUM ('PROPOSED', 'ACTIVE', 'EXPIRED', 'CLEARED');

-- CreateTable
CREATE TABLE "CoordinationCluster" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "members" JSONB NOT NULL,
    "memberCount" INTEGER NOT NULL,
    "itemIds" TEXT[],
    "evidence" JSONB NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "firstSeen" TIMESTAMP(3) NOT NULL,
    "lastSeen" TIMESTAMP(3) NOT NULL,
    "status" "ReviewState" NOT NULL DEFAULT 'PROPOSED',
    "reviewedBy" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoordinationCluster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountFlag" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "entityId" TEXT,
    "criterion" TEXT NOT NULL,
    "evidenceIds" TEXT[],
    "approvals" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "FlagStatus" NOT NULL DEFAULT 'PROPOSED',
    "reviewBy" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountFlag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CoordinationCluster_key_key" ON "CoordinationCluster"("key");

-- CreateIndex
CREATE INDEX "CoordinationCluster_status_score_idx" ON "CoordinationCluster"("status", "score");

-- CreateIndex
CREATE INDEX "AccountFlag_status_idx" ON "AccountFlag"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AccountFlag_platform_handle_criterion_key" ON "AccountFlag"("platform", "handle", "criterion");

