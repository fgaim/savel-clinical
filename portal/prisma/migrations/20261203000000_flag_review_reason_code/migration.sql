-- Structured dismissal reason (clinical/dismissal.ts); reviewReason keeps the optional free-text note.
ALTER TABLE "ClinicalFlag" ADD COLUMN "reviewReasonCode" TEXT;
CREATE INDEX "ClinicalFlag_reviewReasonCode_idx" ON "ClinicalFlag" ("reviewReasonCode");
