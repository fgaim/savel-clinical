-- CreateEnum
CREATE TYPE "KbKind" AS ENUM ('PRIMARY', 'RECORD', 'SECONDARY', 'REFERENCE', 'VERDICT');

-- CreateEnum
CREATE TYPE "KbStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "KbDocument" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" "KbKind" NOT NULL,
    "url" TEXT,
    "citation" TEXT,
    "reliabilityTier" INTEGER NOT NULL DEFAULT 2,
    "tierRationale" TEXT,
    "lang" TEXT NOT NULL DEFAULT 'en',
    "publishedAt" TIMESTAMP(3),
    "status" "KbStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "text" TEXT NOT NULL DEFAULT '',
    "pageCount" INTEGER NOT NULL DEFAULT 0,
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KbDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KbChunk" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "page" INTEGER,
    "text" TEXT NOT NULL,

    CONSTRAINT "KbChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KbDocument_status_idx" ON "KbDocument"("status");

-- CreateIndex
CREATE INDEX "KbChunk_documentId_idx" ON "KbChunk"("documentId");

-- AddForeignKey
ALTER TABLE "KbChunk" ADD CONSTRAINT "KbChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "KbDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Full-text search over passages (English stemming; Ge'ez-script text still matches on exact tokens).
CREATE INDEX "KbChunk_fts_idx" ON "KbChunk" USING GIN (to_tsvector('english', "text"));
