import type { PrismaClient } from "@prisma/client";
import { it, expect, vi } from "vitest";
import { pruneReviews } from "./retention.js";
import { loadEnv } from "../../../packages/shared/src/env.js";
it("defaults to no removal and protects active reviews and current-month usage", async () => {
  const review = { deleteMany: vi.fn() },
    reviewCheckpoint = { deleteMany: vi.fn() };
  const db = { review, reviewCheckpoint } as unknown as PrismaClient;
  const env = loadEnv({
    DATABASE_URL: "postgres://localhost/db",
    REDIS_URL: "redis://localhost",
    GITHUB_WEBHOOK_SECRET: "test-only".repeat(3),
    SESSION_SECRET: "test-only".repeat(5),
  });
  const now = new Date("2026-01-08T00:00:00Z");
  await pruneReviews(db, env, now);
  expect(review.deleteMany).not.toHaveBeenCalled();
  expect(reviewCheckpoint.deleteMany).not.toHaveBeenCalled();
  await pruneReviews(db, { ...env, FAILED_CHECKPOINT_RETENTION_DAYS: 1 }, now);
  expect(review.deleteMany).not.toHaveBeenCalled();
  expect(reviewCheckpoint.deleteMany).toHaveBeenCalledWith({
    where: {
      review: {
        status: "failed",
        finishedAt: { lt: new Date("2026-01-07T00:00:00Z") },
      },
    },
    limit: 1000,
  });
  await pruneReviews(db, { ...env, REVIEW_RETENTION_DAYS: 2 }, now);
  expect(review.deleteMany).toHaveBeenCalledWith({
    where: {
      status: { in: ["completed", "skipped", "failed"] },
      finishedAt: { lt: new Date("2026-01-06T00:00:00Z") },
      calls: { none: { createdAt: { gte: new Date("2026-01-01T00:00:00Z") } } },
    },
    limit: 500,
  });
});
