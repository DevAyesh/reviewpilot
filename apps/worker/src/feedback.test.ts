import type { PrismaClient } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { processEvent } from "./events.js";
const fixture = {
  event: "pull_request_review_comment",
  delivery: "ignore-1",
  payload: {
    action: "created",
    comment: {
      id: 201,
      body: "ignore: intentional behavior",
      in_reply_to_id: 200,
      user: { type: "User" },
    },
    installation: { id: 101 },
    repository: { id: 102, full_name: "demo/sample" },
  },
};
it("records feedback only for a human ignore reply to a comment in the same installed repo", async () => {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const tx = {
    finding: { updateMany },
    webhookDelivery: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
  };
  const db = {
      $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaClient,
    enqueue = vi.fn();
  await processEvent(fixture, db, enqueue);
  await processEvent(
    {
      ...fixture,
      delivery: "ignore-2",
      payload: {
        ...fixture.payload,
        comment: { ...fixture.payload.comment, user: { type: "Bot" } },
      },
    },
    db,
    enqueue,
  );
  expect(updateMany).toHaveBeenCalledExactlyOnceWith({
    where: {
      githubCommentId: "200",
      review: { repoId: "102", repo: { installationId: "101" } },
    },
    data: { feedback: "ignored" },
  });
  expect(enqueue).not.toHaveBeenCalled();
});
