import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { EventJob } from "../../../packages/shared/src/events.js";
import { webhooks } from "./webhooks.js";

const fixtureCases = [
  ["pull_request", "opened"],
  ["pull_request", "synchronize"],
  ["pull_request", "reopened"],
  ["pull_request", "ready_for_review"],
  ["installation", "created"],
  ["installation", "deleted"],
  ["installation_repositories", "added"],
  ["installation_repositories", "removed"],
  ["pull_request_review_comment", "created"],
] as const;

describe("GitHub-shaped signed webhook fixtures", () => {
  it.each(fixtureCases)(
    "queues %s.%s with the expected routing data",
    async (event, action) => {
      const secret = "fixture-only-test-key";
      const body = readFileSync(
        new URL(
          `../../../fixtures/github-webhooks/${event}.${action}.json`,
          import.meta.url,
        ),
        "utf8",
      );
      const signature = createHmac("sha256", secret).update(body).digest("hex");
      const enqueue = vi.fn<(value: EventJob) => Promise<void>>();
      enqueue.mockResolvedValue(undefined);
      const app = express().use("/webhooks/github", webhooks(secret, enqueue));

      const delivery = "361830ae-2a00-4abf-bd02-f54000001234";
      await request(app)
        .post("/webhooks/github")
        .type("json")
        .set("x-github-event", event)
        .set("x-github-delivery", delivery)
        .set("x-hub-signature-256", `sha256=${signature}`)
        .send(body)
        .expect(202, { accepted: true });

      expect(enqueue).toHaveBeenCalledTimes(1);
      const queued = enqueue.mock.calls[0]![0];
      expect(queued).toMatchObject({
        event,
        delivery,
        payload: { action, installation: { id: "34001" } },
      });
      if (queued.event === "pull_request") {
        expect(queued.payload).toMatchObject({
          number: 42,
          repository: { id: "33001", full_name: "sample-org/billing-sample" },
          pull_request: {
            draft: false,
            title: "Preserve total in cents — café receipt",
            head: {
              sha:
                action === "synchronize"
                  ? "adf32e529bc682ba14ee85543967445d82bc53ee"
                  : "9ac32e529bc682ba14ee85543967445d82bc53ed",
            },
          },
        });
      } else if (queued.event === "installation") {
        expect(queued.payload).toMatchObject({
          installation: { account: { login: "sample-org" } },
          repositories: [{ id: "33001" }, { id: "33002" }],
        });
      } else if (queued.event === "installation_repositories") {
        expect(queued.payload).toMatchObject({
          repositories_added: action === "added" ? [{ id: "33002" }] : [],
          repositories_removed: action === "removed" ? [{ id: "33002" }] : [],
        });
      } else {
        expect(queued.payload).toMatchObject({
          repository: { id: "33001" },
          comment: {
            id: "37002",
            in_reply_to_id: "37001",
            user: { type: "User" },
          },
        });
      }
    },
  );
});
