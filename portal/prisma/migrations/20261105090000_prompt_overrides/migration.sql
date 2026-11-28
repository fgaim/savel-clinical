-- CreateTable
CREATE TABLE "PromptOverride" (
    "key" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromptOverride_pkey" PRIMARY KEY ("key")
);

