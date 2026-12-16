import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { pinoHttp } from "pino-http";
import type { DestinationStream } from "pino";
import cookieParser from "cookie-parser";
import { randomUUID } from "node:crypto";
import type { Env } from "../../../packages/shared/src/env.js";
export function http(
  env: Env,
  ready: () => Promise<unknown>,
  logStream?: DestinationStream,
) {
  const app = express();
  if (env.TRUST_PROXY_HOPS) app.set("trust proxy", env.TRUST_PROXY_HOPS);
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
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 240,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
  );
  return app;
}
