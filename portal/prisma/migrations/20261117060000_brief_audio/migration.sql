-- CreateEnum
CREATE TYPE "AudioStatus" AS ENUM ('GENERATING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "Brief" ADD COLUMN     "audioAt" TIMESTAMP(3),
ADD COLUMN     "audioError" TEXT,
ADD COLUMN     "audioHash" TEXT,
ADD COLUMN     "audioPath" TEXT,
ADD COLUMN     "audioSeconds" INTEGER,
ADD COLUMN     "audioStatus" "AudioStatus";

