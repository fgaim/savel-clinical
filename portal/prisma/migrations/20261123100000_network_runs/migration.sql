-- CreateTable
CREATE TABLE "NetworkRun" (
    "id" TEXT NOT NULL DEFAULT erena_short_id('NetworkRun'::text, 5),
    "status" "ScanStatus" NOT NULL DEFAULT 'RUNNING',
    "since" TIMESTAMP(3) NOT NULL,
    "posts" INTEGER NOT NULL DEFAULT 0,
    "noHandle" INTEGER NOT NULL DEFAULT 0,
    "pairs" INTEGER NOT NULL DEFAULT 0,
    "clusters" INTEGER NOT NULL DEFAULT 0,
    "flags" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "NetworkRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NetworkRun_createdAt_idx" ON "NetworkRun"("createdAt");

-- AddForeignKey
ALTER TABLE "NetworkRun" ADD CONSTRAINT "NetworkRun_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

