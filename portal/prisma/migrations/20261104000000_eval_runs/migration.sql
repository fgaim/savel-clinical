-- CreateTable
CREATE TABLE "EvalRun" (
    "id" TEXT NOT NULL,
    "model" TEXT,
    "total" INTEGER NOT NULL,
    "correct" INTEGER NOT NULL,
    "gatesPassed" BOOLEAN NOT NULL,
    "metrics" JSONB NOT NULL,
    "report" TEXT NOT NULL,
    "triggeredById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvalRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EvalRun_createdAt_idx" ON "EvalRun"("createdAt");

