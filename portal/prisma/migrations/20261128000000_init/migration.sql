-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('CLINICIAN', 'ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "KbSourceType" AS ENUM ('EULAR_GUIDELINE', 'EMA_SMPC', 'PUBMED_ABSTRACT', 'CLINICAL_REFERENCE');

-- CreateEnum
CREATE TYPE "KbStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "ChatRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "ConflictStatus" AS ENUM ('NONE', 'CONFLICT', 'RESOLVED');

-- CreateEnum
CREATE TYPE "FlagSeverity" AS ENUM ('INFO', 'AMBER', 'RED');

-- CreateEnum
CREATE TYPE "FlagStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'DISMISSED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "passwordHash" TEXT,
    "mfaSecret" TEXT,
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "timezone" TEXT,
    "dateFormat" TEXT NOT NULL DEFAULT 'iso',
    "timeFormat" TEXT NOT NULL DEFAULT '24',
    "role" "Role" NOT NULL DEFAULT 'CLINICIAN',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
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
CREATE TABLE "SystemSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "PromptOverride" (
    "key" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromptOverride_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "LlmUsage" (
    "id" TEXT NOT NULL,
    "agent" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptKey" TEXT,
    "promptVersion" TEXT,
    "inputRef" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ms" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LlmUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KbDocument" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sourceType" "KbSourceType" NOT NULL,
    "citation" TEXT NOT NULL,
    "url" TEXT,
    "license" TEXT NOT NULL,
    "reliabilityTier" INTEGER NOT NULL DEFAULT 1,
    "publishedAt" TIMESTAMP(3),
    "status" "KbStatus" NOT NULL DEFAULT 'READY',
    "text" TEXT NOT NULL DEFAULT '',
    "metadata" JSONB NOT NULL DEFAULT '{}',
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
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "patientId" TEXT,
    "title" TEXT NOT NULL DEFAULT 'Evidence Q&A',
    "citesJson" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" "ChatRole" NOT NULL,
    "content" TEXT NOT NULL,
    "model" TEXT,
    "citations" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvalRun" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'full',
    "model" TEXT,
    "rulesVer" TEXT,
    "passed" BOOLEAN NOT NULL DEFAULT false,
    "metrics" JSONB NOT NULL,
    "report" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvalRun_pkey" PRIMARY KEY ("id")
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
    "scenarioTag" TEXT NOT NULL DEFAULT 'stable',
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
    "source" TEXT NOT NULL DEFAULT 'synthetic_ehr',
    "provenance" TEXT NOT NULL DEFAULT 'structured_record',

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
    "extractorModel" TEXT NOT NULL DEFAULT 'rule-fallback',
    "promptVersion" TEXT NOT NULL DEFAULT 'v1',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExtractedFact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicalFlag" (
    "id" TEXT NOT NULL,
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
    "status" "FlagStatus" NOT NULL DEFAULT 'OPEN',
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
CREATE TABLE "FlagComment" (
    "id" TEXT NOT NULL,
    "flagId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FlagComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreVisitSummary" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "markdown" TEXT NOT NULL,
    "claimsTotal" INTEGER NOT NULL DEFAULT 0,
    "claimsLinked" INTEGER NOT NULL DEFAULT 0,
    "claimsDropped" INTEGER NOT NULL DEFAULT 0,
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

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "AuditLog_at_idx" ON "AuditLog"("at");

-- CreateIndex
CREATE INDEX "AuditLog_target_idx" ON "AuditLog"("target");

-- CreateIndex
CREATE INDEX "AuditLog_action_idx" ON "AuditLog"("action");

-- CreateIndex
CREATE INDEX "LlmUsage_createdAt_idx" ON "LlmUsage"("createdAt");

-- CreateIndex
CREATE INDEX "LlmUsage_agent_idx" ON "LlmUsage"("agent");

-- CreateIndex
CREATE INDEX "LlmUsage_model_idx" ON "LlmUsage"("model");

-- CreateIndex
CREATE UNIQUE INDEX "KbDocument_slug_key" ON "KbDocument"("slug");

-- CreateIndex
CREATE INDEX "KbDocument_sourceType_idx" ON "KbDocument"("sourceType");

-- CreateIndex
CREATE INDEX "KbDocument_status_idx" ON "KbDocument"("status");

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
CREATE INDEX "EvalRun_kind_idx" ON "EvalRun"("kind");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_syntheticId_key" ON "Patient"("syntheticId");

-- CreateIndex
CREATE INDEX "Patient_region_idx" ON "Patient"("region");

-- CreateIndex
CREATE INDEX "Patient_scenarioTag_idx" ON "Patient"("scenarioTag");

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
CREATE INDEX "ClinicalFlag_patientId_severity_idx" ON "ClinicalFlag"("patientId", "severity");

-- CreateIndex
CREATE INDEX "ClinicalFlag_status_severity_evaluatedAt_idx" ON "ClinicalFlag"("status", "severity", "evaluatedAt");

-- CreateIndex
CREATE INDEX "ClinicalFlag_ruleId_idx" ON "ClinicalFlag"("ruleId");

-- CreateIndex
CREATE INDEX "FlagComment_flagId_createdAt_idx" ON "FlagComment"("flagId", "createdAt");

-- CreateIndex
CREATE INDEX "PreVisitSummary_patientId_createdAt_idx" ON "PreVisitSummary"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "RiskPrediction_patientId_computedAt_idx" ON "RiskPrediction"("patientId", "computedAt");

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KbChunk" ADD CONSTRAINT "KbChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "KbDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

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
ALTER TABLE "ClinicalFlag" ADD CONSTRAINT "ClinicalFlag_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalFlag" ADD CONSTRAINT "ClinicalFlag_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlagComment" ADD CONSTRAINT "FlagComment_flagId_fkey" FOREIGN KEY ("flagId") REFERENCES "ClinicalFlag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlagComment" ADD CONSTRAINT "FlagComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreVisitSummary" ADD CONSTRAINT "PreVisitSummary_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreVisitSummary" ADD CONSTRAINT "PreVisitSummary_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskPrediction" ADD CONSTRAINT "RiskPrediction_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Full-text search index for Knowledge Base passage retrieval
CREATE INDEX IF NOT EXISTS "KbChunk_fts_idx" ON "KbChunk" USING GIN (to_tsvector('english', "text"));
