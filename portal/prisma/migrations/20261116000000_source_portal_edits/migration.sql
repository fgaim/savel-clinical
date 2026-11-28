-- AlterTable
ALTER TABLE "Source" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "editedById" TEXT;

