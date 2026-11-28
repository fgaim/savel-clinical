-- CreateEnum
CREATE TYPE "Pick" AS ENUM ('MUST', 'CONSIDER');

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "pick" "Pick",
ADD COLUMN     "pickNote" TEXT,
ADD COLUMN     "pickedAt" TIMESTAMP(3),
ADD COLUMN     "pickedById" TEXT,
ADD COLUMN     "watchTopicId" TEXT;

-- CreateTable
CREATE TABLE "WatchTopic" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "terms" TEXT[],
    "tag" "Pick" NOT NULL DEFAULT 'CONSIDER',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WatchTopic_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WatchTopic_active_idx" ON "WatchTopic"("active");

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_watchTopicId_fkey" FOREIGN KEY ("watchTopicId") REFERENCES "WatchTopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchTopic" ADD CONSTRAINT "WatchTopic_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

