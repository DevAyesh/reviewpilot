import { describe, expect, it, vi } from "vitest";
import {
  formatDoctor,
  runDoctor,
  type DoctorProbes,
} from "../../../scripts/doctor.js";

const env = {
  DATABASE_URL: "postgresql://localhost/reviewpilot",
  REDIS_URL: "redis://localhost",
  GITHUB_WEBHOOK_SECRET: "unit-test-webhook-secret",
  SESSION_SECRET: "unit-test-session-secret-not-for-production",
};
const live = {
  ...env,
  GITHUB_MODE: "live",
  GITHUB_APP_ID: "42",
  GITHUB_APP_PRIVATE_KEY: "unit-test-placeholder",
  GITHUB_APP_SLUG: "test-reviewpilot",
  GITHUB_CLIENT_ID: "fake-client-id",
  GITHUB_CLIENT_SECRET: "fake-client-secret",
  LLM_PROVIDER: "openai",
  OPENAI_API_KEY: "unit-test-placeholder",
};

function mock() {
  return {
    database: vi.fn(async () => {}),
    redis: vi.fn(async () => {}),
    github: vi.fn(async () => async () => false),
    openai: vi.fn(async () => {}),
  } satisfies DoctorProbes;
}

describe("doctor", () => {
  it("checks both datastores and makes no provider requests in mock mode", async () => {
    const probes = mock();
    const rows = await runDoctor(env, probes);
    expect(rows.map((r) => r.status)).toEqual([
      "PASS",
      "PASS",
      "PASS",
      "PASS",
      "SKIP",
      "SKIP",
      "SKIP",
    ]);
    expect(probes.database).toHaveBeenCalledOnce();
    expect(probes.redis).toHaveBeenCalledOnce();
    expect(probes.github).not.toHaveBeenCalled();
    expect(probes.openai).not.toHaveBeenCalled();
  });

  it("runs live probes and distinguishes no installations from authentication failure", async () => {
    const probes = mock();
    const rows = await runDoctor(live, probes);
    expect(rows.every((r) => r.status === "PASS")).toBe(true);
    expect(formatDoctor(rows)).toContain("No installations yet");
    expect(probes.openai).toHaveBeenCalledOnce();
    probes.github.mockResolvedValueOnce(async () => {
      throw new Error("sensitive Authorization header");
    });
    const failed = await runDoctor(live, probes);
    expect(failed).toContainEqual(
      expect.objectContaining({ check: "GitHub App JWT", status: "PASS" }),
    );
    expect(failed).toContainEqual(
      expect.objectContaining({
        check: "GitHub installations",
        status: "FAIL",
      }),
    );
    expect(formatDoctor(failed)).not.toContain("Authorization");
  });

  it("skips live probes when config is invalid and reports a demo secret in live mode", async () => {
    const probes = mock();
    const malformed = await runDoctor(
      { ...env, LLM_PROVIDER: "sensitive-typo" },
      probes,
    );
    expect(malformed[0]?.status).toBe("FAIL");
    expect(probes.database).not.toHaveBeenCalled();
    expect(formatDoctor(malformed)).not.toContain("sensitive-typo");
    const demo = await runDoctor(
      { ...live, GITHUB_WEBHOOK_SECRET: "local-demo-not-a-live-secret" },
      probes,
    );
    expect(demo[1]?.status).toBe("FAIL");
    expect(formatDoctor(demo)).not.toContain("not-a-live-secret");
  });

  it("bounds a stalled probe, aborts it, and never echoes errors", async () => {
    const probes: DoctorProbes = mock();
    let redisSignal: AbortSignal | undefined;
    probes.redis = async (_, signal) => {
      redisSignal = signal;
      return new Promise(() => {});
    };
    probes.database = async () => {
      throw new Error("sensitive database URL credential");
    };
    const rows = await runDoctor(env, probes, 15);
    expect(rows.filter((r) => r.status === "FAIL").map((r) => r.check)).toEqual(
      ["PostgreSQL", "Redis"],
    );
    expect(redisSignal?.aborted).toBe(true);
    expect(formatDoctor(rows)).not.toContain("credential");
  });
});
