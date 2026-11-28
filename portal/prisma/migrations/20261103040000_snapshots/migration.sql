-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "archiveUrl" TEXT,
ADD COLUMN     "snapshotAt" TIMESTAMP(3),
ADD COLUMN     "snapshotError" TEXT,
ADD COLUMN     "snapshotPath" TEXT,
ADD COLUMN     "snapshotSha256" TEXT;

