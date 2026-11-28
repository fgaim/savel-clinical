-- Savel Clinical — initial schema (squashed). Platform tables forked from erena.fyi @462c769.

-- Short base-62 IDs (savel-core / erena convention) for records that appear in URLs.
CREATE OR REPLACE FUNCTION short_id(tbl text, len integer) RETURNS text
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  alphabet constant text := '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  target integer;
  candidate text;
  pool bytea;
  b integer;
  taken boolean;
BEGIN
  FOR attempt IN 1..20 LOOP
    target := len + attempt / 10;
    candidate := '';
    WHILE length(candidate) < target LOOP
      pool := uuid_send(gen_random_uuid());
      FOR i IN 0..15 LOOP
        CONTINUE WHEN i IN (6, 8);
        b := get_byte(pool, i);
        CONTINUE WHEN b >= 248;
        candidate := candidate || substr(alphabet, 1 + b % 62, 1);
        EXIT WHEN length(candidate) >= target;
      END LOOP;
    END LOOP;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id = $1)', tbl) INTO taken USING candidate;
    IF NOT taken THEN
      RETURN candidate;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'short_id: no free id in % after 20 attempts', tbl;
END $$;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('PATIENT', 'NURSE', 'CLINICIAN', 'CLINICAL_LEAD', 'ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "AuthTokenPurpose" AS ENUM ('INVITE', 'RESET');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('MENTION', 'ASSIGNED', 'COMMENT', 'FLAG_RED', 'PRO_SUBMITTED', 'BRIEF_READY', 'RULESET_REVIEW', 'RULESET_DECIDED', 'SYSTEM');

-- CreateEnum
CREATE TYPE "KbKind" AS ENUM ('GUIDELINE', 'PRODUCT_INFO', 'LITERATURE', 'REFERENCE', 'UPLOAD');

-- CreateEnum
CREATE TYPE "KbStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "ChatRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "ConflictStatus" AS ENUM ('NONE', 'CONFLICT', 'RESOLVED');

-- CreateEnum
CREATE TYPE "RuleSetStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'ACTIVE', 'RETIRED', 'REJECTED');

-- CreateEnum
CREATE TYPE "FlagSeverity" AS ENUM ('INFO', 'AMBER', 'RED');

-- CreateEnum
CREATE TYPE "FlagStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'DISMISSED', 'SNOOZED', 'RESOLVED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "title" TEXT,
    "passwordHash" TEXT,
    "mfaSecret" TEXT,
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "emailBriefs" BOOLEAN NOT NULL DEFAULT false,
    "emailWeeklyBrief" BOOLEAN NOT NULL DEFAULT false,
    "unsubscribeToken" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "emailNotifications" BOOLEAN NOT NULL DEFAULT false,
    "timezone" TEXT,
    "dateFormat" TEXT NOT NULL DEFAULT 'iso',
    "timeFormat" TEXT NOT NULL DEFAULT '24',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "image" TEXT,
    "role" "Role" NOT NULL DEFAULT 'CLINICIAN',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "invitedById" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "patientId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'api',
    "prefix" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApiToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" "AuthTokenPurpose" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "payload" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromptOverride" (
    "key" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromptOverride_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "UserPhoto" (
    "userId" TEXT NOT NULL,
    "large" BYTEA NOT NULL,
    "small" BYTEA NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPhoto_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "SavedView" (
    "id" TEXT NOT NULL DEFAULT short_id('SavedView'::text, 5),
    "userId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Comment" (
    "id" TEXT NOT NULL DEFAULT short_id('Comment'::text, 6),
    "flagId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "parentId" TEXT,
    "body" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlagAssignee" (
    "flagId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FlagAssignee_pkey" PRIMARY KEY ("flagId","userId")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL DEFAULT short_id('Notification'::text, 6),
    "userId" TEXT NOT NULL,
    "actorId" TEXT,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "href" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KbDocument" (
    "id" TEXT NOT NULL DEFAULT short_id('KbDocument'::text, 5),
    "title" TEXT NOT NULL,
    "kind" "KbKind" NOT NULL,
    "url" TEXT,
    "citation" TEXT,
    "license" TEXT,
    "citeKey" TEXT,
    "reliabilityTier" INTEGER NOT NULL DEFAULT 2,
    "tierRationale" TEXT,
    "lang" TEXT NOT NULL DEFAULT 'en',
    "publishedAt" TIMESTAMP(3),
    "status" "KbStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "text" TEXT NOT NULL DEFAULT '',
    "pageCount" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KbDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KbChunk" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "section" TEXT,
    "page" INTEGER,
    "text" TEXT NOT NULL,

    CONSTRAINT "KbChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatConversation" (
    "id" TEXT NOT NULL DEFAULT short_id('ChatConversation'::text, 6),
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'New chat',
    "about" JSONB,
    "patientId" TEXT,
    "refs" JSONB NOT NULL DEFAULT '[]',
    "sharedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL DEFAULT short_id('ChatMessage'::text, 8),
    "conversationId" TEXT NOT NULL,
    "parentId" TEXT,
    "role" "ChatRole" NOT NULL,
    "content" TEXT NOT NULL,
    "steps" JSONB,
    "proposals" JSONB,
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvalRun" (
    "id" TEXT NOT NULL DEFAULT short_id('EvalRun'::text, 5),
    "kind" TEXT NOT NULL DEFAULT 'full',
    "model" TEXT,
    "rulesVer" TEXT,
    "passed" BOOLEAN NOT NULL DEFAULT false,
    "metrics" JSONB NOT NULL,
    "report" TEXT NOT NULL,
    "triggeredById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvalRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LlmUsage" (
    "id" TEXT NOT NULL,
    "agent" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptKey" TEXT,
    "promptVersion" TEXT,
    "subjectRef" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ms" INTEGER NOT NULL DEFAULT 0,
    "cached" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LlmUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Patient" (
    "id" TEXT NOT NULL,
    "syntheticId" TEXT NOT NULL,
    "givenName" TEXT NOT NULL,
    "familyName" TEXT NOT NULL,
    "birthDate" DATE NOT NULL,
    "sex" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "diagnosisDate" DATE NOT NULL,
    "rfPositive" BOOLEAN NOT NULL DEFAULT true,
    "acpaPositive" BOOLEAN NOT NULL DEFAULT true,
    "comorbidities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "smoker" BOOLEAN NOT NULL DEFAULT false,
    "primaryClinicianId" TEXT,
    "archetype" TEXT NOT NULL DEFAULT 'typical',
    "syntheticSeed" INTEGER NOT NULL DEFAULT 42,
    "groundTruth" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Patient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Encounter" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "encounterType" TEXT NOT NULL DEFAULT 'outpatient_rheumatology',
    "clinicianName" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "summary" TEXT,

    CONSTRAINT "Encounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Observation" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "category" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "valueNum" DOUBLE PRECISION,
    "valueText" TEXT,
    "unit" TEXT,
    "refLow" DOUBLE PRECISION,
    "refHigh" DOUBLE PRECISION,
    "source" TEXT NOT NULL DEFAULT 'synthetic_ehr',
    "provenance" TEXT NOT NULL DEFAULT 'structured_record',
    "questionnaireId" TEXT,

    CONSTRAINT "Observation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationStatement" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "drugName" TEXT NOT NULL,
    "drugClass" TEXT NOT NULL,
    "dose" DOUBLE PRECISION NOT NULL,
    "doseUnit" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "route" TEXT NOT NULL DEFAULT 'oral',
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'active',
    "isFullDose" BOOLEAN NOT NULL DEFAULT true,
    "taperingReviewAt" TIMESTAMP(3),
    "changeReason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'synthetic_ehr',

    CONSTRAINT "MedicationStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicalNote" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT,
    "authoredAt" TIMESTAMP(3) NOT NULL,
    "authorRole" TEXT NOT NULL DEFAULT 'rheumatologist',
    "authorName" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "rawText" TEXT NOT NULL,
    "extractedAt" TIMESTAMP(3),

    CONSTRAINT "ClinicalNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtractedFact" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "factType" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "unit" TEXT,
    "sourceSpanStart" INTEGER NOT NULL DEFAULT 0,
    "sourceSpanEnd" INTEGER NOT NULL DEFAULT 0,
    "sourceQuote" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
    "conflictStatus" "ConflictStatus" NOT NULL DEFAULT 'NONE',
    "conflictDetail" TEXT,
    "extractorModel" TEXT NOT NULL DEFAULT 'baseline-regex',
    "promptVersion" TEXT NOT NULL DEFAULT 'v1',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExtractedFact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appointment" (
    "id" TEXT NOT NULL DEFAULT short_id('Appointment'::text, 6),
    "patientId" TEXT NOT NULL,
    "clinicianId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 30,
    "kind" TEXT NOT NULL DEFAULT 'rheumatologist',
    "status" TEXT NOT NULL DEFAULT 'booked',
    "reason" TEXT,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionnaireResponse" (
    "id" TEXT NOT NULL DEFAULT short_id('QuestionnaireResponse'::text, 6),
    "patientId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "answers" JSONB NOT NULL,
    "scores" JSONB NOT NULL DEFAULT '{}',
    "note" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "QuestionnaireResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuleSet" (
    "id" TEXT NOT NULL DEFAULT short_id('RuleSet'::text, 5),
    "version" TEXT NOT NULL,
    "status" "RuleSetStatus" NOT NULL DEFAULT 'DRAFT',
    "clinicallyValidated" BOOLEAN NOT NULL DEFAULT false,
    "yaml" TEXT NOT NULL,
    "changelog" TEXT,
    "authorId" TEXT,
    "approverId" TEXT,
    "reviewNote" TEXT,
    "backtest" JSONB,
    "submittedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RuleSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicalFlag" (
    "id" TEXT NOT NULL DEFAULT short_id('ClinicalFlag'::text, 6),
    "patientId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "ruleVersion" TEXT NOT NULL,
    "ruleName" TEXT NOT NULL,
    "ruleValidationStatus" TEXT NOT NULL DEFAULT 'draft_requires_clinical_validation',
    "severity" "FlagSeverity" NOT NULL,
    "title" TEXT NOT NULL,
    "promptForReview" TEXT NOT NULL,
    "citationKey" TEXT NOT NULL,
    "citationText" TEXT NOT NULL,
    "triggeringEventIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "computedValues" JSONB NOT NULL DEFAULT '{}',
    "onsetAt" TIMESTAMP(3),
    "dataKey" TEXT NOT NULL DEFAULT '',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "status" "FlagStatus" NOT NULL DEFAULT 'OPEN',
    "snoozedUntil" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewReason" TEXT,
    "explanation" TEXT,
    "explanationModel" TEXT,
    "explanationPromptVer" TEXT,
    "evaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicalFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreVisitSummary" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "markdown" TEXT NOT NULL,
    "claimsTotal" INTEGER NOT NULL DEFAULT 0,
    "claimsLinked" INTEGER NOT NULL DEFAULT 0,
    "claimsDropped" INTEGER NOT NULL DEFAULT 0,
    "droppedClaims" JSONB NOT NULL DEFAULT '[]',
    "sources" JSONB NOT NULL DEFAULT '[]',
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL DEFAULT 'v1',
    "guardrailPassed" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreVisitSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskPrediction" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "modelVersion" TEXT NOT NULL,
    "flareRisk12m" DOUBLE PRECISION NOT NULL,
    "riskBand" TEXT NOT NULL,
    "topContributors" JSONB NOT NULL DEFAULT '[]',
    "disclaimer" TEXT NOT NULL DEFAULT 'Experimental — trained on synthetic data — not clinically valid.',
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskPrediction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicBrief" (
    "id" TEXT NOT NULL DEFAULT short_id('ClinicBrief'::text, 5),
    "kind" TEXT NOT NULL DEFAULT 'weekly',
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "title" TEXT NOT NULL,
    "markdown" TEXT NOT NULL,
    "stats" JSONB NOT NULL DEFAULT '{}',
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicBrief_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_unsubscribeToken_key" ON "User"("unsubscribeToken");

-- CreateIndex
CREATE UNIQUE INDEX "User_patientId_key" ON "User"("patientId");

-- CreateIndex
CREATE UNIQUE INDEX "ApiToken_tokenHash_key" ON "ApiToken"("tokenHash");

-- CreateIndex
CREATE INDEX "ApiToken_userId_idx" ON "ApiToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AuthToken_tokenHash_key" ON "AuthToken"("tokenHash");

-- CreateIndex
CREATE INDEX "AuthToken_userId_idx" ON "AuthToken"("userId");

-- CreateIndex
CREATE INDEX "AuditLog_at_idx" ON "AuditLog"("at");

-- CreateIndex
CREATE INDEX "AuditLog_target_idx" ON "AuditLog"("target");

-- CreateIndex
CREATE INDEX "AuditLog_action_idx" ON "AuditLog"("action");

-- CreateIndex
CREATE INDEX "SavedView_userId_scope_idx" ON "SavedView"("userId", "scope");

-- CreateIndex
CREATE INDEX "Comment_flagId_createdAt_idx" ON "Comment"("flagId", "createdAt");

-- CreateIndex
CREATE INDEX "FlagAssignee_userId_idx" ON "FlagAssignee"("userId");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "KbDocument_citeKey_key" ON "KbDocument"("citeKey");

-- CreateIndex
CREATE INDEX "KbDocument_status_idx" ON "KbDocument"("status");

-- CreateIndex
CREATE INDEX "KbDocument_kind_idx" ON "KbDocument"("kind");

-- CreateIndex
CREATE INDEX "KbChunk_documentId_idx" ON "KbChunk"("documentId");

-- CreateIndex
CREATE INDEX "ChatConversation_userId_updatedAt_idx" ON "ChatConversation"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "ChatConversation_patientId_idx" ON "ChatConversation"("patientId");

-- CreateIndex
CREATE INDEX "ChatMessage_conversationId_createdAt_idx" ON "ChatMessage"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "EvalRun_createdAt_idx" ON "EvalRun"("createdAt");

-- CreateIndex
CREATE INDEX "LlmUsage_at_idx" ON "LlmUsage"("at");

-- CreateIndex
CREATE INDEX "LlmUsage_agent_idx" ON "LlmUsage"("agent");

-- CreateIndex
CREATE INDEX "LlmUsage_subjectRef_idx" ON "LlmUsage"("subjectRef");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_syntheticId_key" ON "Patient"("syntheticId");

-- CreateIndex
CREATE INDEX "Patient_region_idx" ON "Patient"("region");

-- CreateIndex
CREATE INDEX "Patient_primaryClinicianId_idx" ON "Patient"("primaryClinicianId");

-- CreateIndex
CREATE INDEX "Encounter_patientId_occurredAt_idx" ON "Encounter"("patientId", "occurredAt");

-- CreateIndex
CREATE INDEX "Observation_patientId_observedAt_idx" ON "Observation"("patientId", "observedAt");

-- CreateIndex
CREATE INDEX "Observation_patientId_code_observedAt_idx" ON "Observation"("patientId", "code", "observedAt");

-- CreateIndex
CREATE INDEX "MedicationStatement_patientId_startDate_idx" ON "MedicationStatement"("patientId", "startDate");

-- CreateIndex
CREATE INDEX "MedicationStatement_drugClass_idx" ON "MedicationStatement"("drugClass");

-- CreateIndex
CREATE INDEX "ClinicalNote_patientId_authoredAt_idx" ON "ClinicalNote"("patientId", "authoredAt");

-- CreateIndex
CREATE INDEX "ExtractedFact_patientId_idx" ON "ExtractedFact"("patientId");

-- CreateIndex
CREATE INDEX "ExtractedFact_noteId_idx" ON "ExtractedFact"("noteId");

-- CreateIndex
CREATE INDEX "ExtractedFact_conflictStatus_idx" ON "ExtractedFact"("conflictStatus");

-- CreateIndex
CREATE INDEX "Appointment_startsAt_idx" ON "Appointment"("startsAt");

-- CreateIndex
CREATE INDEX "Appointment_patientId_startsAt_idx" ON "Appointment"("patientId", "startsAt");

-- CreateIndex
CREATE INDEX "QuestionnaireResponse_patientId_submittedAt_idx" ON "QuestionnaireResponse"("patientId", "submittedAt");

-- CreateIndex
CREATE INDEX "QuestionnaireResponse_submittedAt_idx" ON "QuestionnaireResponse"("submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RuleSet_version_key" ON "RuleSet"("version");

-- CreateIndex
CREATE INDEX "RuleSet_status_idx" ON "RuleSet"("status");

-- CreateIndex
CREATE INDEX "ClinicalFlag_patientId_severity_idx" ON "ClinicalFlag"("patientId", "severity");

-- CreateIndex
CREATE INDEX "ClinicalFlag_status_severity_evaluatedAt_idx" ON "ClinicalFlag"("status", "severity", "evaluatedAt");

-- CreateIndex
CREATE INDEX "ClinicalFlag_openedAt_idx" ON "ClinicalFlag"("openedAt");

-- CreateIndex
CREATE INDEX "ClinicalFlag_ruleId_idx" ON "ClinicalFlag"("ruleId");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicalFlag_patientId_ruleId_key" ON "ClinicalFlag"("patientId", "ruleId");

-- CreateIndex
CREATE INDEX "PreVisitSummary_patientId_createdAt_idx" ON "PreVisitSummary"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "RiskPrediction_patientId_computedAt_idx" ON "RiskPrediction"("patientId", "computedAt");

-- CreateIndex
CREATE INDEX "ClinicBrief_createdAt_idx" ON "ClinicBrief"("createdAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthToken" ADD CONSTRAINT "AuthToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPhoto" ADD CONSTRAINT "UserPhoto_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_flagId_fkey" FOREIGN KEY ("flagId") REFERENCES "ClinicalFlag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlagAssignee" ADD CONSTRAINT "FlagAssignee_flagId_fkey" FOREIGN KEY ("flagId") REFERENCES "ClinicalFlag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlagAssignee" ADD CONSTRAINT "FlagAssignee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlagAssignee" ADD CONSTRAINT "FlagAssignee_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KbChunk" ADD CONSTRAINT "KbChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "KbDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Patient" ADD CONSTRAINT "Patient_primaryClinicianId_fkey" FOREIGN KEY ("primaryClinicianId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Encounter" ADD CONSTRAINT "Encounter_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Observation" ADD CONSTRAINT "Observation_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Observation" ADD CONSTRAINT "Observation_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "Encounter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationStatement" ADD CONSTRAINT "MedicationStatement_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalNote" ADD CONSTRAINT "ClinicalNote_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalNote" ADD CONSTRAINT "ClinicalNote_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "Encounter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedFact" ADD CONSTRAINT "ExtractedFact_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedFact" ADD CONSTRAINT "ExtractedFact_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "ClinicalNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_clinicianId_fkey" FOREIGN KEY ("clinicianId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionnaireResponse" ADD CONSTRAINT "QuestionnaireResponse_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleSet" ADD CONSTRAINT "RuleSet_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleSet" ADD CONSTRAINT "RuleSet_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalFlag" ADD CONSTRAINT "ClinicalFlag_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalFlag" ADD CONSTRAINT "ClinicalFlag_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreVisitSummary" ADD CONSTRAINT "PreVisitSummary_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreVisitSummary" ADD CONSTRAINT "PreVisitSummary_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskPrediction" ADD CONSTRAINT "RiskPrediction_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Full-text search over knowledge passages (query only through lib/retrieval.ts).
CREATE INDEX "KbChunk_fts_idx" ON "KbChunk" USING GIN (to_tsvector('english', "text"));
CREATE INDEX "ClinicalNote_fts_idx" ON "ClinicalNote" USING GIN (to_tsvector('simple', "rawText"));
