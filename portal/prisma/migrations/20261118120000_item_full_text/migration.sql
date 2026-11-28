-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "body" TEXT,
ADD COLUMN     "bodyError" TEXT,
ADD COLUMN     "bodyFetchedAt" TIMESTAMP(3),
ADD COLUMN     "synopsis" TEXT;

