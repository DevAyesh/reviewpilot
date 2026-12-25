import type { PrismaClient } from "@prisma/client";
import type { Env } from "../../../packages/shared/src/env.js";

export async function pruneReviews(
  db: PrismaClient,
  env: Pick<Env, "REVIEW_RETENTION_DAYS" | "FAILED_CHECKPOINT_RETENTION_DAYS">,
  now: Date,
) {
  const cutoff = (days: number) => new Date(now.getTime() - days * 86_400_000);
  if (env.FAILED_CHECKPOINT_RETENTION_DAYS) {
    await db.reviewCheckpoint.deleteMany({
      where: {
        review: {
          status: "failed",
          finishedAt: { lt: cutoff(env.FAILED_CHECKPOINT_RETENTION_DAYS) },
        },
      },
      limit: 1000,
    });
  }
  if (!env.REVIEW_RETENTION_DAYS) return;
  // Deletion cascades to findings, checkpoints and calls. Preserve this month's ledger.
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  await db.review.deleteMany({
    where: {
      status: { in: ["completed", "skipped", "failed"] },
      finishedAt: { lt: cutoff(env.REVIEW_RETENTION_DAYS) },
      calls: { none: { createdAt: { gte: month } } },
    },
    limit: 500,
  });
}
