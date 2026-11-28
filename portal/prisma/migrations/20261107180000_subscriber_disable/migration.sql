-- AlterEnum
ALTER TYPE "SubscriberStatus" ADD VALUE 'DISABLED';

-- AlterTable
ALTER TABLE "Subscriber" ADD COLUMN     "affiliation" TEXT,
ADD COLUMN     "disabledAt" TIMESTAMP(3),
ADD COLUMN     "disabledById" TEXT;

-- AddForeignKey
ALTER TABLE "Subscriber" ADD CONSTRAINT "Subscriber_disabledById_fkey" FOREIGN KEY ("disabledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

