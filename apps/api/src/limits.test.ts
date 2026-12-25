import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { loadEnv } from "../../../packages/shared/src/env.js";
import { clientIp, limit, redisCounter, type Counter } from "./limits.js";
const env = loadEnv({
  DATABASE_URL: "postgres://localhost/test",
  REDIS_URL: "redis://localhost",
  GITHUB_WEBHOOK_SECRET: "test-only-test-only",
  SESSION_SECRET: "test-only".repeat(5),
});
function app(counter: Counter) {
  const server = express();
  for (const name of ["dashboard", "webhooks", "auth"] as const)
    server.get("/" + name, limit(env, counter, name), (_, res) =>
      res.sendStatus(200),
    );
  return server;
}
describe("request limits", () => {
  it("requires every proxy IP and the exact number of hops", () => {
    const config = {
      TRUST_PROXY_HOPS: 2,
      TRUSTED_PROXY_IPS: ["10.1.1.1", "10.1.1.2"],
    };
    const header = "192.0.2.10, 10.1.1.2";
    expect(clientIp("::ffff:10.1.1.1", header, config)).toBe("192.0.2.10");
    expect(clientIp("192.0.2.7", header, config)).toBe("192.0.2.7");
    for (const h of [
      "1.2.3.4, " + header,
      "bad, 10.1.1.2",
      "192.0.2.10, 10.1.1.3",
      "192.0.2.1",
    ])
      expect(clientIp("10.1.1.1", h, config)).toBe("10.1.1.1");
    expect(clientIp("10.1.1.1", header, env)).toBe("10.1.1.1");
  });
  it("shares counters across processes, separates routes and ignores forged headers", async () => {
    const counts = new Map<string, number>();
    const counter: Counter = async (key) => {
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return [n, 20];
    };
    const a = app(counter),
      b = app(counter);
    for (let i = 0; i < 30; i++)
      await request(a)
        .get("/auth")
        .set("X-Forwarded-For", "192.0.2." + i)
        .expect(200);
    await request(b).get("/auth").expect(429).expect("Retry-After", "20");
    await request(b)
      .get("/dashboard")
      .expect(200)
      .expect("RateLimit", /limit=240/);
    await request(b)
      .get("/webhooks")
      .expect(200)
      .expect("RateLimit", /limit=600/);
  });
  it("fails closed on Redis errors or malformed replies", async () => {
    const redis = {
      eval: vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(null),
    };
    const server = app(redisCounter(redis));
    for (const path of ["/auth", "/dashboard"])
      await request(server).get(path).expect(503).expect("Retry-After", "5");
  });
});
