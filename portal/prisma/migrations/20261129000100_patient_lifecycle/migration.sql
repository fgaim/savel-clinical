-- Patient record lifecycle (register, close, entered in error) and retractable Portal-entered assessments.
CREATE TYPE "PatientStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ENTERED_IN_ERROR');

ALTER TABLE "Patient"
  ADD COLUMN "origin" TEXT NOT NULL DEFAULT 'generator',
  ADD COLUMN "registeredById" TEXT,
  ADD COLUMN "status" "PatientStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "statusReason" TEXT,
  ADD COLUMN "statusNote" TEXT,
  ADD COLUMN "statusAt" TIMESTAMP(3),
  ADD COLUMN "statusById" TEXT;
CREATE INDEX "Patient_status_idx" ON "Patient"("status");

ALTER TABLE "Encounter"
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'final',
  ADD COLUMN "enteredById" TEXT,
  ADD COLUMN "retractedReason" TEXT,
  ADD COLUMN "retractedById" TEXT,
  ADD COLUMN "retractedAt" TIMESTAMP(3);

ALTER TABLE "Observation" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'final';
