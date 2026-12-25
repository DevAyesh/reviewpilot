import "dotenv/config";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { signature } from "../apps/api/src/webhooks.js";
const api = process.env.PUBLIC_API_URL ?? "http://localhost:4000";
const web = process.env.WEB_URL ?? "http://localhost:3000";
const local = (url: string) =>
  ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
assert(
  process.env.GITHUB_MODE === "mock" && local(api) && local(web),
  "Smoke test requires a local mock deployment",
);
const req = (url: string, opts?: RequestInit) =>
  fetch(url, { ...opts, signal: AbortSignal.timeout(4000) });
async function waitFor(fn: () => Promise<boolean>, label: string) {
  for (let i = 0; i < 60; i++) {
    if (await fn().catch(() => false)) return;
    await sleep(500);
  }
  throw new Error("Timed out waiting for " + label);
}
await waitFor(async () => (await req(api + "/readyz")).ok, "API readiness");
const original = JSON.parse(
  await readFile("fixtures/pull_request.json", "utf8"),
);
original.number = 100_000 + Math.floor(Math.random() * 1_000_000);
const body = Buffer.from(JSON.stringify(original));
const delivery = randomUUID();
const replay = (valid = true) =>
  req(api + "/webhooks/github", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-event": "pull_request",
      "x-github-delivery": delivery,
      "x-hub-signature-256": signature(
        valid ? process.env.GITHUB_WEBHOOK_SECRET! : "invalid",
        body,
      ),
    },
    body: new Uint8Array(body),
  });
assert.equal((await replay(false)).status, 401);
assert.equal((await replay()).status, 202);
assert.equal((await replay()).status, 202);
const login = await req(web + "/rp-api/auth/demo", { redirect: "manual" });
const cookie = login.headers.get("set-cookie")?.split(";")[0];
assert(cookie, "Demo login did not issue a session");
const headers = { cookie };
assert.equal((await req(api + "/api/repos/102")).status, 401);
assert.equal(
  (
    await req(api + "/api/repos/102/settings", {
      method: "PATCH",
      headers: {
        ...headers,
        origin: "https://example.test",
        "content-type": "application/json",
      },
      body: '{"enabled":false}',
    })
  ).status,
  403,
);
let id = "";
await waitFor(async () => {
  const response = await req(api + "/api/repos/102", { headers });
  const data = (await response.json()) as {
    reviews?: Array<{
      id: string;
      pr: number;
      status: string;
      _count: { findings: number };
    }>;
  };
  const rows =
    data.reviews?.filter(
      (x) => x.pr === original.number && x.status === "completed",
    ) ?? [];
  if (rows.length !== 1 || rows[0]?._count.findings !== 1) return false;
  id = rows[0].id;
  return true;
}, "one completed review with one finding");
await waitFor(async () => {
  const response = await req(web + "/reviews/" + id, { headers });
  return (
    response.ok &&
    (await response.text()).includes("Preserve dollar conversion")
  );
}, "the finding to render in the dashboard");
const result = await req(web + "/rp-api/api/reviews/" + id, { headers });
const stored = (await result.json()) as {
  findings: Array<{ githubCommentId: string }>;
};
const commentId = stored.findings[0]?.githubCommentId;
assert(commentId, "The finding has no mapped GitHub comment ID");
const feedback = Buffer.from(
  JSON.stringify({
    action: "created",
    installation: { id: 101 },
    repository: { id: 102, full_name: "demo/reviewpilot-example" },
    comment: {
      id: 901,
      body: "ignore: smoke test",
      in_reply_to_id: commentId,
      user: { type: "User" },
    },
  }),
);
const received = await req(api + "/webhooks/github", {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-github-event": "pull_request_review_comment",
    "x-github-delivery": randomUUID(),
    "x-hub-signature-256": signature(
      process.env.GITHUB_WEBHOOK_SECRET!,
      feedback,
    ),
  },
  body: new Uint8Array(feedback),
});
assert.equal(received.status, 202);
await waitFor(async () => {
  const r = await req(web + "/rp-api/api/reviews/" + id, { headers });
  const review = (await r.json()) as {
    findings: Array<{ feedback: string | null }>;
  };
  return review.findings[0]?.feedback === "ignored";
}, "ignore-reply feedback to persist");
const token = process.env.METRICS_TOKEN;
if (token) assert.equal((await req(api + "/metrics")).status, 401);
const metrics = await req(api + "/metrics", {
  redirect: "error",
  headers: token ? { authorization: "Bearer " + token } : {},
});
assert.equal(metrics.status, 200);
assert(
  (await metrics.text()).includes(
    'reviewpilot_reviews_total{status="completed"}',
  ),
);
console.log(
  "Verified signed webhook, delivery deduplication, review persistence, dashboard rendering, proxied auth, CSRF, and feedback.",
);
