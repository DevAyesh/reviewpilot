-- CreateTable
CREATE TABLE "ModelCall" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "reservedTokens" INTEGER NOT NULL DEFAULT 0,
    "estimatedCost" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ModelCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewCheckpoint" (
    "reviewId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewCheckpoint_pkey" PRIMARY KEY ("reviewId","key")
);

-- CreateIndex
CREATE INDEX "ModelCall_installationId_createdAt_idx" ON "ModelCall"("installationId", "createdAt");

-- CreateIndex
CREATE INDEX "ModelCall_reviewId_requestKey_idx" ON "ModelCall"("reviewId", "requestKey");

-- AddForeignKey
ALTER TABLE "ModelCall" ADD CONSTRAINT "ModelCall_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewCheckpoint" ADD CONSTRAINT "ReviewCheckpoint_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Preserve existing monthly totals exactly once when switching to call accounting.
INSERT INTO "ModelCall" (
    "id", "reviewId", "installationId", "requestKey", "kind", "status",
    "tokensIn", "tokensOut", "estimatedCost", "createdAt", "completedAt"
)
SELECT 'legacy-' || r."id", r."id", repo."installationId", 'legacy', 'legacy', 'completed',
       r."tokensIn", r."tokensOut", r."estimatedCost", r."startedAt", r."finishedAt"
FROM "Review" r JOIN "Repository" repo ON repo."id" = r."repoId"
WHERE r."tokensIn" > 0 OR r."tokensOut" > 0 OR r."estimatedCost" > 0;
