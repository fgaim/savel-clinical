-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'CLAIM_RESURFACED';

-- AlterTable
ALTER TABLE "Claim" ADD COLUMN     "resurfacedAlertAt" TIMESTAMP(3);

