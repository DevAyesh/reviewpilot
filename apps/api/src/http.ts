import express from "express";
import helmet from "helmet";
import { limit, type Counter } from "./limits.js";
import { pinoHttp } from "pino-http";
import type { DestinationStream } from "pino";
import cookieParser from "cookie-parser";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { Env } from "../../../packages/shared/src/env.js";
export function http(
  env: Env,
  ready: () => Promise<unknown>,
  count: Counter,
  logStream?: DestinationStream,
) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    pinoHttp(
      {
        genReqId: (_req, res) => {
          const id = randomUUID();
          res.setHeader("x-request-id", id);
          return id;
        },
        serializers: {
          req: (r) => ({ id: r.id, method: r.method }),
          res: (r) => ({ statusCode: r.statusCode }),
          err: () => ({ type: "request_error" }),
        },
      },
      logStream,
    ),
  );
  app.use(cookieParser(env.SESSION_SECRET));
  app.get("/healthz", (_req, res) => {
    res.json({ ok: true });
  });
  app.get("/readyz", async (_req, res) => {
    const timer = AbortSignal.timeout(800);
    try {
      await Promise.race([
        ready(),
        new Promise<never>((_, reject) =>
          timer.addEventListener("abort", () => reject(new Error("timeout")), {
            once: true,
          }),
        ),
      ]);
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });
  app.use("/webhooks", limit(env, count, "webhooks"));
  app.use("/auth", limit(env, count, "auth"));
  if (env.METRICS_TOKEN) {
    const hash = (value: string) => createHash("sha256").update(value).digest();
    const expected = hash("Bearer " + env.METRICS_TOKEN);
    app.use("/metrics", (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (!timingSafeEqual(hash(req.get("authorization") ?? ""), expected)) {
        res.set("WWW-Authenticate", "Bearer").sendStatus(401);
        return;
      }
      next();
    });
  }
  app.use(
    ["/api", "/public-config", "/metrics"],
    limit(env, count, "dashboard"),
  );
  return app;
}
