import { describe, expect, it } from "vitest";
import { Finding, GhId, JobSchema, mergeSettings, Settings } from "./types.js";
import { loadEnv } from "./env.js";
describe("boundaries", () => {
  it("merges explicit overrides without resetting dashboard values", () =>
    expect(
      mergeSettings({ enabled: false, maxComments: 4 }, { enabled: true }),
    ).toMatchObject({ enabled: true, maxComments: 4, language: "English" }));
  it("rejects extra settings, repeated categories, invalid rules and IDs", () => {
    for (const v of [
      { foo: true },
      { categories: ["bug", "bug"] },
      { rules: "x".repeat(1001) },
    ])
      expect(Settings.safeParse(v).success).toBe(false);
    expect(GhId.parse(123)).toBe("123");
    expect(GhId.safeParse(1e22).success).toBe(false);
    expect(JobSchema.safeParse({ pr: 1 }).success).toBe(false);
    expect(Finding.safeParse({ line: -1 }).success).toBe(false);
  });
  it("only enables production with live services, proper auth and secure URLs", () => {
    const base = {
      DATABASE_URL: "postgres://local",
      REDIS_URL: "redis://local",
      GITHUB_WEBHOOK_SECRET: "local-demo-secret-value",
      SESSION_SECRET: "local-demo-session-very-long-value",
    };
    expect(loadEnv(base).LLM_PROVIDER).toBe("mock");
    expect(() => loadEnv({ ...base, NODE_ENV: "production" })).toThrow(
      "HTTPS required",
    );
    expect(() => loadEnv({ ...base, LLM_PROVIDER: "openai" })).toThrow(
      "OPENAI_API_KEY",
    );
  });
});
