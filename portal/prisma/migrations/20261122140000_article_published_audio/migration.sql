-- AlterTable
ALTER TABLE "Article" ADD COLUMN     "publishedAudioAt" TIMESTAMP(3),
ADD COLUMN     "publishedAudioError" TEXT,
ADD COLUMN     "publishedAudioHash" TEXT,
ADD COLUMN     "publishedAudioSeconds" INTEGER,
ADD COLUMN     "publishedAudioStatus" "AudioStatus";

