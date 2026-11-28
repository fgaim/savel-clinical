-- AlterTable
ALTER TABLE "User" ADD COLUMN     "dateFormat" TEXT NOT NULL DEFAULT 'iso',
ADD COLUMN     "timeFormat" TEXT NOT NULL DEFAULT '24',
ADD COLUMN     "timezone" TEXT;

