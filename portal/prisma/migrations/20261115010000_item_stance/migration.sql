-- CreateEnum
CREATE TYPE "Stance" AS ENUM ('HOSTILE', 'CRITICAL', 'NEUTRAL', 'SUPPORTIVE');

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "stance" "Stance";

