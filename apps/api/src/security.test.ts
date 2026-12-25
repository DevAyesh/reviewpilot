import { createHash } from "node:crypto";
import { Writable } from "node:stream";
import { gzipSync } from "node:zlib";
import type { PrismaClient } from "@prisma/client";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadEnv } from "../../../packages/shared/src/env.js";
import { auth, replaceGrants } from "./auth.js";
import { dashboard } from "./dashboard.js";
import { http } from "./http.js";
import { signature, webhooks } from "./webhooks.js";

const base = {
  NODE_ENV: "test",
  WEB_URL: "http://localhost:3000",
  PUBLIC_API_URL: "http://localhost:4000",
  DATABASE_URL: "postgresql://localhost/reviewpilot",
  REDIS_URL: "redis://localhost:6379",
  SESSION_SECRET: "test-only reviewpilot cookie fixture phrase",
  GITHUB_WEBHOOK_SECRET: "test-only reviewpilot hook fixture phrase",
};
const live = {
  ...base,
  METRICS_TOKEN: "fixture-metrics-authorization-value",
  NODE_ENV: "production",
  WEB_URL: "https://reviews.example.test",
  PUBLIC_API_URL: "https://reviews.example.test/rp-api",
  GITHUB_MODE: "live",
  GITHUB_APP_ID: "42",
  GITHUB_APP_PRIVATE_KEY: "fixture only; not an actual private key",
  GITHUB_CLIENT_ID: "local-oauth-client",
  GITHUB_CLIENT_SECRET: "local-oauth-fixture-only",
  GITHUB_APP_SLUG: "reviewpilot-test",
};

function setup(vars = base) {
  const env = loadEnv(vars);
  const tx = {
    user: { upsert: vi.fn().mockResolvedValue({}) },
    repoGrant: { deleteMany: vi.fn().mockResolvedValue({}) },
    repository: {
      findFirst: vi.fn().mockResolvedValue({ id: "102", settings: null }),
    },
    repoSettings: { upsert: vi.fn().mockResolvedValue({}) },
    settingsAudit: { create: vi.fn() },
  };
  const db = {
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;
  const logs: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, finish) {
      logs.push(chunk.toString());
      finish();
    },
  });
  const enqueue = vi.fn().mockResolvedValue(undefined);
  const app = http(
    env,
    async () => undefined,
    async () => [1, 60],
    sink,
  );
  app.use("/auth", auth(env, db));
  app.use("/api", dashboard(env, db));
  app.use("/hooks", webhooks(env.GITHUB_WEBHOOK_SECRET, enqueue));
  app.use(
    (
      error: { status?: number },
      _req: unknown,
      res: { sendStatus(status: number): void },
      _next: unknown,
    ) => {
      void _next; // Keep Express error-middleware arity.
      res.sendStatus(error.status ?? 500);
    },
  );
  app.get("/metrics", (_req, res) => res.sendStatus(200));
  return { app, tx, logs, enqueue, env };
}

function cookiePair(
  response: { headers: Record<string, unknown> },
  name: string,
) {
  const header = response.headers["set-cookie"];
  if (!Array.isArray(header)) throw new Error("Expected a cookie");
  const line = header.find(
    (x: unknown) => typeof x === "string" && x.startsWith(name + "="),
  );
  if (typeof line !== "string") throw new Error("Expected cookie: " + name);
  return line;
}

const checkSecureCookie = (line: string) => {
  expect(line).toContain("HttpOnly");
  expect(line).toContain("Secure");
  expect(line).toContain("SameSite=Lax");
  expect(line).toContain("Path=/");
  expect(line).not.toContain("Domain=");
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("requires an unlogged metrics bearer in production and allows local opt-out", async () => {
  expect(() => loadEnv({ ...live, METRICS_TOKEN: undefined })).toThrow(
    "METRICS_TOKEN",
  );
  const { app, logs } = setup(live);
  await request(app).get("/metrics").expect(401);
  await request(app)
    .get("/metrics")
    .set("Authorization", "Bearer wrong")
    .expect(401);
  await request(app)
    .get("/metrics")
    .set("Authorization", "Bearer " + live.METRICS_TOKEN)
    .expect(200);
  expect(logs.join("")).not.toContain(live.METRICS_TOKEN);
  await request(setup().app).get("/metrics").expect(200);
});
describe("GitHub OAuth and session boundaries", () => {
  it("replaces 1,000 grants in one transaction with batched writes", async () => {
    const tx = {
      user: { upsert: vi.fn() },
      installation: { createMany: vi.fn() },
      $executeRaw: vi.fn().mockResolvedValue(1000),
      repoGrant: { deleteMany: vi.fn(), createMany: vi.fn() },
    };
    const transaction = vi.fn((fn: (arg: typeof tx) => Promise<void>) =>
      fn(tx),
    );
    const db = { $transaction: transaction } as unknown as PrismaClient;
    const grants = Array.from({ length: 1000 }, (_, i) => ({
      id: String(i + 1),
      fullName: "org/repo-" + i,
      installationId: "80",
      account: "org",
      manage: i % 2 === 0,
    }));
    const user = { id: "22", login: "dev" };
    await replaceGrants(db, user, [...grants, grants[0]!]);
    expect(transaction).toHaveBeenCalledOnce();
    expect(tx.repoGrant.deleteMany).toHaveBeenCalledWith({
      where: { userId: "22" },
    });
    expect(tx.installation.createMany).toHaveBeenCalledWith({
      data: [{ id: "80", account: "org" }],
      skipDuplicates: true,
    });
    expect(tx.$executeRaw).toHaveBeenCalledOnce();
    expect(tx.repoGrant.createMany).toHaveBeenCalledOnce();
    expect(tx.repoGrant.createMany.mock.calls[0]![0].data).toEqual(
      grants.map((g) => ({ userId: "22", repoId: g.id, canManage: g.manage })),
    );
    tx.$executeRaw.mockResolvedValueOnce(999);
    await expect(replaceGrants(db, user, grants)).rejects.toThrow(
      "installation changed",
    );
    expect(tx.repoGrant.createMany).toHaveBeenCalledOnce();
  });
  it("uses PKCE and a signed, expiring state cookie; exchanges only a valid callback", async () => {
    const { app, logs, tx } = setup(live);
    const fakeToken = "oauth response marker only";
    const fetchFixture = vi.fn(async (address: string) => {
      if (address.endsWith("/access_token"))
        return Response.json({ access_token: fakeToken });
      if (address.endsWith("/user"))
        return Response.json({ id: 20, login: "demo-user" });
      return Response.json({ installations: [] });
    });
    vi.stubGlobal("fetch", fetchFixture);
    const entry = await request(app).get("/auth/github").expect(302);
    const stateLine = cookiePair(entry, "rp_state");
    checkSecureCookie(stateLine);
    expect(stateLine).toContain("Max-Age=600");
    const pair = stateLine.split(";")[0]!;
    if (!entry.headers.location) throw new Error("Expected OAuth redirect");
    const authorize = new URL(entry.headers.location);
    expect(authorize.origin).toBe("https://github.com");
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorize.searchParams.get("redirect_uri")).toBe(
      live.PUBLIC_API_URL + "/auth/github/callback",
    );

    const state = authorize.searchParams.get("state")!;
    await request(app)
      .get("/auth/github/callback")
      .query({ state, code: "valid-demo-code" })
      .expect(400);
    const wrong = await request(app)
      .get("/auth/github/callback")
      .set("Cookie", pair)
      .query({ state: "9".repeat(64), code: "valid-demo-code" })
      .expect(400);
    expect(wrong.headers["set-cookie"]).toBeUndefined();
    await request(app)
      .get("/auth/github/callback")
      .set("Cookie", pair)
      .query({ state, code: "" })
      .expect(400);
    expect(fetchFixture).not.toHaveBeenCalled();

    const done = await request(app)
      .get("/auth/github/callback")
      .set("Cookie", pair)
      .query({ state, code: "valid-demo-code" })
      .expect(302);
    expect(done.headers.location).toBe(live.WEB_URL + "/dashboard");
    const access = cookiePair(done, "rp_session");
    checkSecureCookie(access);
    expect(access).toContain("Max-Age=1800");
    expect(cookiePair(done, "rp_state")).toMatch(/Expires=Thu, 01 Jan 1970/i);
    const first = fetchFixture.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(first[0]).toBe("https://github.com/login/oauth/access_token");
    expect(first[1].redirect).toBe("error");
    const tokenRequest = JSON.parse(String(first[1].body)) as {
      code_verifier: string;
    };
    expect(
      createHash("sha256")
        .update(tokenRequest.code_verifier)
        .digest("base64url"),
    ).toBe(authorize.searchParams.get("code_challenge"));
    expect(JSON.stringify(tx.user.upsert.mock.calls)).not.toContain(fakeToken);
    expect(access).not.toContain(fakeToken);
    const output = logs.join("");
    expect(output).toContain("statusCode");
    for (const blocked of [
      fakeToken,
      state,
      "valid-demo-code",
      tokenRequest.code_verifier,
      live.GITHUB_CLIENT_SECRET,
      pair,
    ]) {
      expect(output).not.toContain(blocked);
    }
  });

  it("rejects expired state and cross-site demo or sign-in navigation", async () => {
    const { app } = setup(live);
    const fetchFixture = vi.fn();
    vi.stubGlobal("fetch", fetchFixture);
    await request(app)
      .get("/auth/github")
      .set("sec-fetch-site", "cross-site")
      .expect(403);
    const entry = await request(app).get("/auth/github").expect(302);
    if (!entry.headers.location) throw new Error("Expected OAuth redirect");
    const state = new URL(entry.headers.location).searchParams.get("state")!;
    const cookie = cookiePair(entry, "rp_state").split(";")[0]!;
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 601_000);
    await request(app)
      .get("/auth/github/callback")
      .set("Cookie", cookie)
      .query({ state, code: "demo" })
      .expect(400);
    expect(fetchFixture).not.toHaveBeenCalled();
    await request(app).get("/auth/demo").expect(404);
    await request(setup().app)
      .get("/auth/demo")
      .set("sec-fetch-site", "cross-site")
      .expect(403);
  });

  it("requires the exact UI origin on both browser mutations", async () => {
    const { app, tx, env } = setup();
    const demo = await request(app).get("/auth/demo").expect(302);
    const cookie = cookiePair(demo, "rp_session").split(";")[0]!;
    for (const origin of [
      "https://example.test",
      "null",
      env.WEB_URL + ".example.test",
    ]) {
      await request(app)
        .patch("/api/repos/102/settings")
        .set("Cookie", cookie)
        .set("Origin", origin)
        .send({ enabled: false })
        .expect(403);
      await request(app)
        .post("/auth/logout")
        .set("Cookie", cookie)
        .set("Origin", origin)
        .expect(403);
    }
    await request(app)
      .patch("/api/repos/102/settings")
      .set("Cookie", cookie)
      .send({ enabled: false })
      .expect(403);
    await request(app).post("/auth/logout").set("Cookie", cookie).expect(403);
    await request(app)
      .patch("/api/repos/102/settings")
      .set("Cookie", cookie)
      .set("Origin", env.WEB_URL)
      .type("text/plain")
      .send("settings")
      .expect(403);
    expect(tx.repoSettings.upsert).not.toHaveBeenCalled();
    expect(tx.settingsAudit.create).not.toHaveBeenCalled();
    await request(app)
      .patch("/api/repos/102/settings")
      .set("Cookie", cookie)
      .set("Origin", env.WEB_URL)
      .send({ enabled: false })
      .expect(200);
    expect(tx.repoSettings.upsert).toHaveBeenCalledTimes(1);
    expect(tx.settingsAudit.create).toHaveBeenCalledWith({
      data: { repoId: "102", actorId: "1", fields: ["enabled"] },
    });
    await request(app)
      .patch("/api/repos/102/settings")
      .set("Cookie", cookie)
      .set("Origin", env.WEB_URL)
      .send({ rules: "private rule example" })
      .expect(200);
    expect(tx.settingsAudit.create).toHaveBeenLastCalledWith({
      data: { repoId: "102", actorId: "1", fields: ["rules"] },
    });
    await request(app)
      .post("/auth/logout")
      .set("Cookie", cookie)
      .set("Origin", env.WEB_URL)
      .expect(303);
  });
});

describe("webhook ingress and logging", () => {
  it("validates the exact bytes and never records payload, cookie, or header contents", async () => {
    const { app, logs, env, enqueue } = setup();
    const marker = "diff or review fixture with café";
    const query = "unauthenticated-debug-marker";
    const body =
      '{ "action":"opened","number":12,"installation":{"id":101},' +
      '"repository":{"id":102,"full_name":"demo/reviewpilot-example"},' +
      '"pull_request":{"draft":false,"title":' +
      JSON.stringify(marker) +
      ',"head":{"sha":"' +
      "a".repeat(40) +
      '"},"user":{"login":"tester","type":"User"}} }\n';
    const sig = signature(env.GITHUB_WEBHOOK_SECRET, Buffer.from(body));
    const common = {
      "X-Hub-Signature-256": sig,
      "X-GitHub-Event": "pull_request",
      "X-GitHub-Delivery": "raw-security-test",
    };
    await request(app)
      .post("/hooks")
      .query({ debug: query })
      .set(common)
      .set("Cookie", "test=private-cookie-marker")
      .set("Authorization", "Bearer fixture-header-marker")
      .type("json")
      .send(body)
      .expect(202);
    await request(app)
      .post("/hooks")
      .set(common)
      .type("json")
      .send(JSON.stringify(JSON.parse(body)))
      .expect(401);
    await request(app)
      .post("/hooks")
      .set(common)
      .set("Content-Encoding", "gzip")
      .type("json")
      .send(gzipSync(body))
      .expect(415);
    expect(enqueue).toHaveBeenCalledTimes(1);
    const output = logs.join("");
    expect(output).toContain("statusCode");
    for (const withheld of [
      marker,
      query,
      sig,
      env.GITHUB_WEBHOOK_SECRET,
      "private-cookie-marker",
      "fixture-header-marker",
      "raw-security-test",
    ]) {
      expect(output).not.toContain(withheld);
    }
  });
});
