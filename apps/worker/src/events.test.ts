import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { processEvent } from "./events.js";
import fixture from "../../../fixtures/pull_request.json" with { type: "json" };
const e = { event: "pull_request", delivery: "one", payload: fixture };
function fake() {
  const tx = {
    webhookDelivery: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
    },
    pullHead: {
      findUnique: vi.fn(),
      upsert: vi
        .fn()
        .mockResolvedValue({ sha: fixture.pull_request.head.sha, seq: 1n }),
    },
    repository: {
      findUnique: vi
        .fn()
        .mockResolvedValue({
          id: "102",
          installationId: "101",
          active: true,
          installation: { active: true },
          settings: null,
        }),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    installation: { upsert: vi.fn() },
    finding: { updateMany: vi.fn() },
  };
  const db = {
    $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaClient;
  return { tx, db, enqueue: vi.fn().mockResolvedValue({}) };
}
describe("event consumer", () => {
  it("records delivery and enqueues the mapped head", async () => {
    const { db, tx, enqueue } = fake();
    await processEvent(e, db, enqueue);
    expect(tx.webhookDelivery.create).toHaveBeenCalledWith({
      data: { deliveryId: "one" },
    });
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: "102", pr: 12, seq: "1" }),
    );
  });
  it("re-enqueues the matching head after a lost queue insertion but not superseded deliveries", async () => {
    const { db, tx, enqueue } = fake();
    tx.webhookDelivery.findUnique.mockResolvedValue({});
    tx.pullHead.findUnique
      .mockResolvedValueOnce({ sha: fixture.pull_request.head.sha, seq: 2n })
      .mockResolvedValueOnce({ sha: "b".repeat(40), seq: 3n });
    await processEvent(e, db, enqueue);
    await processEvent(e, db, enqueue);
    expect(tx.webhookDelivery.create).not.toHaveBeenCalled();
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
  it("skips disabled settings and checks installation identity", async () => {
    const { db, tx, enqueue } = fake();
    tx.repository.findUnique
      .mockResolvedValueOnce({
        id: "102",
        installationId: "101",
        active: true,
        installation: { active: true },
        settings: { value: { enabled: false } },
      })
      .mockResolvedValueOnce({
        id: "102",
        installationId: "200",
        active: true,
        installation: { active: true },
      });
    await processEvent(e, db, enqueue);
    await processEvent({ ...e, delivery: "two" }, db, enqueue);
    expect(enqueue).not.toHaveBeenCalled();
    expect(tx.webhookDelivery.create).toHaveBeenCalledTimes(2);
  });
  it("updates installed repositories and deactivates removed ones", async () => {
    const { db, tx, enqueue } = fake();
    await processEvent(
      {
        event: "installation_repositories",
        delivery: "add",
        payload: {
          action: "added",
          installation: { id: 101, account: { login: "demo" } },
          repositories_added: [fixture.repository],
          repositories_removed: [{ id: 103, full_name: "demo/old" }],
        },
      },
      db,
      enqueue,
    );
    await processEvent(
      {
        event: "installation",
        delivery: "del",
        payload: { action: "deleted", installation: { id: 101 } },
      },
      db,
      enqueue,
    );
    expect(tx.repository.upsert).toHaveBeenCalledTimes(1);
    expect(tx.repository.updateMany).toHaveBeenCalledTimes(2);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
