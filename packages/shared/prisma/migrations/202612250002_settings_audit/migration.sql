-- CreateTable
CREATE TABLE "SettingsAudit" (
    "id" TEXT NOT NULL,
    "repoId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fields" TEXT[],

    CONSTRAINT "SettingsAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SettingsAudit_repoId_changedAt_idx" ON "SettingsAudit"("repoId", "changedAt");

-- CreateIndex
CREATE INDEX "Review_status_finishedAt_idx" ON "Review"("status", "finishedAt");
