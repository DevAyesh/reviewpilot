import "dotenv/config";
import { createHash } from "node:crypto";
import type { ErrorRequestHandler } from "express";
import { loadEnv } from "../../../packages/shared/src/env.js";
import { db } from "../../../packages/shared/src/db.js";
import { queues } from "../../../packages/shared/src/queues.js";
import { http } from "./http.js";
import { redisCounter } from "./limits.js";
import { webhooks } from "./webhooks.js";
import { auth } from "./auth.js";
import { dashboard } from "./dashboard.js";
const env = loadEnv(),
  q = queues(env.REDIS_URL, env.REVIEW_DRY_RUN);
q.connection.on("error", () => console.error("Redis connection unavailable"));
const limiter = q.connection.duplicate({
  commandTimeout: 1000,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 0,
});
limiter.on("error", () => console.error("Rate limiter unavailable"));
const app = http(
  env,
  () => Promise.all([db.$queryRaw`SELECT 1`, q.connection.ping()]),
  redisCounter(limiter),
);
app.use(
  "/webhooks/github",
  webhooks(env.GITHUB_WEBHOOK_SECRET, (e) =>
    q.events.add("github", e, {
      jobId: createHash("sha256").update(e.delivery).digest("hex"),
    }),
  ),
);
app.use("/auth", auth(env, db));
app.use("/api", dashboard(env, db));
app.get("/public-config", (_req, res) => {
  res.json({
    mode: env.GITHUB_MODE,
    installUrl: env.GITHUB_APP_SLUG
      ? "https://github.com/apps/" + env.GITHUB_APP_SLUG + "/installations/new"
      : null,
  });
});
app.get("/metrics", async (_req, res) => {
  const [status, time] = await Promise.all([
    db.review.groupBy({
      by: ["status"],
      _count: { _all: true },
      where: { status: { in: ["completed", "failed", "skipped"] } },
    }),
    db.$queryRaw<
      Array<{ seconds: number; count: number }>
    >`SELECT COALESCE(SUM(EXTRACT(EPOCH FROM ("finishedAt"-"startedAt"))),0)::float8 AS seconds, COUNT(*)::int AS count FROM "Review" WHERE "finishedAt" IS NOT NULL`,
  ]);
  res
    .type("text/plain")
    .send(
      [
        ...status.map(
          (s) =>
            'reviewpilot_reviews_total{status="' +
            s.status +
            '"} ' +
            s._count._all,
        ),
        "reviewpilot_review_duration_seconds_sum " + (time[0]?.seconds ?? 0),
        "reviewpilot_review_duration_seconds_count " + (time[0]?.count ?? 0),
      ].join("\n") + "\n",
    );
});
const onError: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const status =
    typeof error?.status === "number" &&
    error.status >= 400 &&
    error.status < 500
      ? Number(error.status)
      : 500;
  req.log.error({ status }, "Request failed");
  res.status(status).json({
    error: status === 500 ? "Internal server error" : "Invalid request",
  });
};
app.use(onError);
const server = app.listen(env.PORT, () =>
  console.log("ReviewPilot API listening on " + env.PORT),
);
let closing = false;
for (const s of ["SIGINT", "SIGTERM"] as const)
  process.once(s, () => {
    if (closing) return;
    closing = true;
    server.close(() => {
      limiter.disconnect();
      void Promise.all([db.$disconnect(), q.close()]).catch(() => {
        process.exitCode = 1;
      });
    });
    setTimeout(() => server.closeAllConnections(), 5000).unref();
  });
