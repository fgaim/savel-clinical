-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ANALYST', 'REVIEWER', 'EDITOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "ItemStatus" AS ENUM ('NEW', 'TRIAGED', 'FAILED');

-- CreateEnum
CREATE TYPE "Target" AS ENUM ('ERITREA_TARGETED', 'ERITREA_POSITIVE', 'OTHER');

-- CreateEnum
CREATE TYPE "Harm" AS ENUM ('NONE', 'ABUSE', 'DEHUMANIZATION', 'INCITEMENT');

-- CreateEnum
CREATE TYPE "Veracity" AS ENUM ('SUPPORTED', 'REFUTED', 'MISLEADING', 'UNVERIFIED', 'NOT_A_CLAIM');

-- CreateEnum
CREATE TYPE "Action" AS ENUM ('REBUT', 'PUSH', 'REPORT', 'RESEARCH', 'NO_ACTION');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'ACCEPTED', 'CHANGED', 'REJECTED');

-- CreateEnum
CREATE TYPE "EntityKind" AS ENUM ('PERSON', 'ORGANIZATION', 'OUTLET', 'ACCOUNT');

-- CreateEnum
CREATE TYPE "EntityStatus" AS ENUM ('PROPOSED', 'CONFIRMED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "DraftKind" AS ENUM ('REBUTTAL_THREAD', 'SHORT_REPLY', 'ARTICLE', 'PLATFORM_REPORT');

-- CreateEnum
CREATE TYPE "BriefKind" AS ENUM ('DAILY', 'WEEKLY');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "passwordHash" TEXT,
    "role" "Role" NOT NULL DEFAULT 'ANALYST',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "invitedById" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "payload" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Source" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'news',
    "tier" INTEGER NOT NULL DEFAULT 2,
    "url" TEXT NOT NULL DEFAULT '',
    "params" JSONB NOT NULL DEFAULT '{}',
    "maxItems" INTEGER NOT NULL DEFAULT 60,
    "maxAgeDays" INTEGER NOT NULL DEFAULT 3,
    "intervalMinutes" INTEGER NOT NULL DEFAULT 360,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "lastCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Item" (
    "id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'web',
    "sourceId" TEXT,
    "alsoSeenIn" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "title" TEXT NOT NULL DEFAULT '',
    "text" TEXT NOT NULL DEFAULT '',
    "lang" TEXT,
    "authorName" TEXT,
    "authorHandle" TEXT,
    "parentUrl" TEXT,
    "publishedAt" TIMESTAMP(3),
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signals" JSONB NOT NULL DEFAULT '{}',
    "capturedById" TEXT,
    "analystNote" TEXT,
    "status" "ItemStatus" NOT NULL DEFAULT 'NEW',
    "triageAttempts" INTEGER NOT NULL DEFAULT 0,
    "relevance" INTEGER,
    "significance" INTEGER,
    "target" "Target",
    "harm" "Harm",
    "veracity" "Veracity",
    "action" "Action",
    "topics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "claims" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "oneLiner" TEXT,
    "whyItMatters" TEXT,
    "triageModel" TEXT,
    "triagedAt" TIMESTAMP(3),
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "storyKey" TEXT,
    "reviewStatus" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "finalAction" "Action",
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "entityId" TEXT,

    CONSTRAINT "Item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Entity" (
    "id" TEXT NOT NULL,
    "kind" "EntityKind" NOT NULL,
    "displayName" TEXT NOT NULL,
    "statedAffiliation" TEXT,
    "publicBio" TEXT,
    "status" "EntityStatus" NOT NULL DEFAULT 'PROPOSED',
    "confirmedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Entity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntityAccount" (
    "id" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "publicUrl" TEXT,
    "linkSourceUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntityAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntityAttribute" (
    "id" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntityAttribute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Draft" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "kind" "DraftKind" NOT NULL,
    "lang" TEXT NOT NULL DEFAULT 'en',
    "body" TEXT NOT NULL,
    "model" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Draft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Brief" (
    "id" TEXT NOT NULL,
    "kind" "BriefKind" NOT NULL,
    "date" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "markdown" TEXT NOT NULL,
    "model" TEXT,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Brief_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "AuditLog_at_idx" ON "AuditLog"("at");

-- CreateIndex
CREATE INDEX "AuditLog_target_idx" ON "AuditLog"("target");

-- CreateIndex
CREATE UNIQUE INDEX "Item_canonicalUrl_key" ON "Item"("canonicalUrl");

-- CreateIndex
CREATE INDEX "Item_status_idx" ON "Item"("status");

-- CreateIndex
CREATE INDEX "Item_action_reviewStatus_idx" ON "Item"("action", "reviewStatus");

-- CreateIndex
CREATE INDEX "Item_collectedAt_idx" ON "Item"("collectedAt");

-- CreateIndex
CREATE INDEX "Item_score_idx" ON "Item"("score");

-- CreateIndex
CREATE INDEX "Item_storyKey_idx" ON "Item"("storyKey");

-- CreateIndex
CREATE INDEX "Item_entityId_idx" ON "Item"("entityId");

-- CreateIndex
CREATE INDEX "Entity_status_idx" ON "Entity"("status");

-- CreateIndex
CREATE UNIQUE INDEX "EntityAccount_platform_handle_key" ON "EntityAccount"("platform", "handle");

-- CreateIndex
CREATE UNIQUE INDEX "Brief_kind_date_key" ON "Brief"("kind", "date");

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_capturedById_fkey" FOREIGN KEY ("capturedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntityAccount" ADD CONSTRAINT "EntityAccount_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntityAttribute" ADD CONSTRAINT "EntityAttribute_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

