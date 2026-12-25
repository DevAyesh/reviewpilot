import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import { DelayedError, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import pino from "pino";
import { loadEnv } from "../../../packages/shared/src/env.js";
import { db } from "../../../packages/shared/src/db.js";
import { queues, retention } from "../../../packages/shared/src/queues.js";
import {
  JobSchema,
  type ReviewJob,
} from "../../../packages/shared/src/types.js";
import { processEvent } from "./events.js";
import { makeGitHub } from "./github.js";
import { provider } from "./llm.js";
import { runReview } from "./review.js";
import { store } from "./store.js";
import { reviewWindow } from "./window.js";
import { pruneReviews } from "./retention.js";
const env = loadEnv(),
  log = pino(),
  q = queues(env.REDIS_URL, env.REVIEW_DRY_RUN);
log.info({ dryRun: env.REVIEW_DRY_RUN }, "Review worker started");
const consumer = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const gh = makeGitHub(env),
  llm = provider(env),
  persistence = store(db, env.GITHUB_MODE === "mock");
const key = (value: string) => createHash("sha256").update(value).digest("hex");
const backoffStrategy = (attempts: number, _type?: string, err?: Error) => {
  const header = (err as { response?: { headers?: Record<string, string> } })
    ?.response?.headers;
  const wait = Number(header?.["retry-after"] ?? 0) * 1000;
  const reset =
    header?.["x-ratelimit-remaining"] === "0"
      ? Number(header["x-ratelimit-reset"] ?? 0) * 1000 - Date.now()
      : 0;
  const status = (err as { status?: number })?.status;
  return Math.min(
    3600000,
    Math.max(
      status === 403 || status === 429 ? 60_000 : 2 ** attempts * 1000,
      Number.isFinite(wait) ? wait : 0,
      Number.isFinite(reset) ? reset : 0,
    ),
  );
};
const events = new Worker(
  q.names.events,
  async (job) => {
    await processEvent(job.data, db, (item: ReviewJob) =>
      q.reviews.add("review", item, {
        jobId: key(item.repoId + ":" + item.pr + ":" + item.sha),
      }),
    );
  },
  { connection: consumer, concurrency: 1, settings: { backoffStrategy } },
);
const reviews = new Worker(
  q.names.reviews,
  async (job, token) => {
    const item = JobSchema.parse(job.data),
      lock = "rp:installation:" + item.installationId,
      owner = randomUUID();
    if (
      (await q.connection.set(
        lock,
        owner,
        "PX",
        env.JOB_TIMEOUT_MS + 10_000,
        "NX",
      )) !== "OK"
    ) {
      await job.moveToDelayed(Date.now() + 4000, token);
      throw new DelayedError();
    }
    try {
      await reviewWindow(job, token, env.JOB_TIMEOUT_MS, (signal, progress) =>
        runReview(
          item,
          gh,
          persistence,
          llm,
          {
            maxFiles: env.MAX_FILES,
            maxLines: env.MAX_LINES_PER_FILE,
            maxTokens: env.MAX_TOKENS_PER_REVIEW,
            monthly: env.MONTHLY_TOKEN_BUDGET,
            inputRate: env.OPENAI_INPUT_USD_PER_MILLION,
            outputRate: env.OPENAI_OUTPUT_USD_PER_MILLION,
          },
          signal,
          env.REVIEW_DRY_RUN
            ? (result) =>
                log.info(
                  { jobId: job.id, pr: item.pr, ...result },
                  "Dry-run review",
                )
            : undefined,
          progress,
        ),
      );
    } finally {
      await q.connection.eval(
        "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
        1,
        lock,
        owner,
      );
    }
  },
  {
    connection: consumer,
    concurrency: env.WORKER_CONCURRENCY,
    settings: { backoffStrategy },
  },
);
async function finalFailure(kind: string, job: Job) {
  await q.dead.add(
    "failed",
    { kind, jobId: job.id, attempts: job.attemptsMade },
    { jobId: key(kind + String(job.id)) },
  );
  if (kind === "reviews" && !env.REVIEW_DRY_RUN) {
    const r = JobSchema.safeParse(job.data);
    if (r.success)
      await db.review.updateMany({
        where: {
          repoId: r.data.repoId,
          headSha: r.data.sha,
          pr: r.data.pr,
          status: { notIn: ["completed", "skipped"] },
        },
        data: {
          status: "failed",
          failure: "Retry limit reached",
          finishedAt: new Date(),
        },
      });
  }
}
for (const [kind, worker] of [
  ["events", events],
  ["reviews", reviews],
] as const) {
  worker.on("error", () => log.error({ kind }, "Worker connection error"));
  worker.on("completed", (job) =>
    log.info({ kind, jobId: job.id }, "Job completed"),
  );
  worker.on("failed", (job) => {
    if (!job) return;
    log.warn({ kind, jobId: job.id, attempt: job.attemptsMade }, "Job failed");
    if (job.attemptsMade >= (job.opts.attempts ?? 1))
      void finalFailure(kind, job).catch(() =>
        log.error({ kind, jobId: job.id }, "Dead-letter persistence failed"),
      );
  });
}
const gc = setInterval(() => {
  if (!env.REVIEW_DRY_RUN)
    void pruneReviews(db, env, new Date()).catch(() =>
      log.warn("Review cleanup failed"),
    );
  void db.webhookDelivery
    .deleteMany({
      where: { processedAt: { lt: new Date(Date.now() - retention * 1000) } },
    })
    .catch(() => log.warn("Delivery cleanup failed"));
}, 3600000);
gc.unref();
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  clearInterval(gc);
  await Promise.all([events.close(), reviews.close()]);
  await q.close();
  consumer.disconnect();
  await db.$disconnect();
}
for (const s of ["SIGTERM", "SIGINT"] as const)
  process.once(s, () => {
    void close().catch(() => {
      process.exitCode = 1;
    });
  });
