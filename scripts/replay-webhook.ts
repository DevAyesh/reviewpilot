import "dotenv/config";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { signature } from "../apps/api/src/webhooks.js";
const name = process.argv[2] ?? "fixtures/pull_request.json";
const body = await readFile(name);
const endpoint = new URL(process.env.PUBLIC_API_URL ?? "http://localhost:4000");
if (
  process.env.GITHUB_MODE !== "mock" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)
)
  throw new Error("Replay requires a loopback URL and GITHUB_MODE=mock");
const secret =
  process.env.GITHUB_WEBHOOK_SECRET ??
  "local-demo-webhook-secret-not-for-production";
const response = await fetch(new URL("/webhooks/github", endpoint), {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-github-event": "pull_request",
    "x-github-delivery": randomUUID(),
    "x-hub-signature-256": signature(secret, body),
  },
  body: new Uint8Array(body),
});
if (!response.ok) throw new Error("Replay returned HTTP " + response.status);
console.log(
  "Webhook accepted (HTTP " +
    response.status +
    "); watch the dashboard for PR #12.",
);
