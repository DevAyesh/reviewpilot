import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import { loadEnv } from "./env.js";
it("runs in the workspace", () =>
  expect(new URL("https://example.test").hostname).toBe("example.test"));

it("keeps the documented quick start offline with retention and proxy trust disabled", () => {
  const env = loadEnv(parse(readFileSync(".env.example")));
  expect(env).toMatchObject({
    GITHUB_MODE: "mock",
    LLM_PROVIDER: "mock",
    REVIEW_RETENTION_DAYS: 0,
    FAILED_CHECKPOINT_RETENTION_DAYS: 0,
    TRUST_PROXY_HOPS: 0,
    TRUSTED_PROXY_IPS: [],
  });
  expect(env.METRICS_TOKEN).toBeUndefined();
});
