import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { webhooks, signature } from "./webhooks.js";
import type { EventJob } from "../../../packages/shared/src/events.js";
const secret = "demo-not-a-real-secret";
const payload = {
  action: "opened",
  number: 1,
  installation: { id: 101 },
  repository: { id: 102, full_name: "demo/sample" },
  pull_request: {
    head: { sha: "a".repeat(40) },
    draft: false,
    title: "Cleanup",
    user: { type: "User", login: "owner" },
  },
};
function setup() {
  const queue = new Map<string, EventJob>();
  const enqueue = vi.fn(async (e: EventJob) => {
    queue.set(e.delivery, e);
  });
  const app = express().use("/webhook", webhooks(secret, enqueue));
  function send(p: unknown = payload, valid = true, delivery = "test-1") {
    const body = JSON.stringify(p);
    return request(app)
      .post("/webhook")
      .type("json")
      .set("x-github-event", "pull_request")
      .set("x-github-delivery", delivery)
      .set(
        "x-hub-signature-256",
        signature(valid ? secret : "other", Buffer.from(body)),
      )
      .send(body);
  }
  return { send, queue, enqueue };
}
describe("signed GitHub events", () => {
  it("accepts a valid raw payload and queues it", async () => {
    const { send, queue } = setup();
    expect((await send()).status).toBe(202);
    expect(queue.get("test-1")?.event).toBe("pull_request");
  });
  it("rejects a bad signature and never queues it", async () => {
    const { send, enqueue } = setup();
    expect((await send(payload, false)).status).toBe(401);
    expect(enqueue).not.toHaveBeenCalled();
  });
  it("uses a stable delivery key so queue insertion is idempotent", async () => {
    const { send, queue } = setup();
    expect((await send()).status).toBe(202);
    expect((await send()).status).toBe(202);
    expect(queue.size).toBe(1);
  });
  it("skips drafts and invalid input", async () => {
    const { send, enqueue } = setup();
    expect(
      (
        await send({
          ...payload,
          pull_request: { ...payload.pull_request, draft: true },
        })
      ).body.ignored,
    ).toBe(true);
    expect((await send({})).status).toBe(400);
    expect(enqueue).not.toHaveBeenCalled();
  });
  it("returns 503 rather than silently dropping work if Redis rejects the add", async () => {
    const { send, enqueue } = setup();
    enqueue.mockRejectedValueOnce(new Error("offline"));
    expect((await send()).status).toBe(503);
  });
});
