import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { store } from "./store.js";
import type { Positioned } from "./review.js";
import type { ReviewJob } from "../../../packages/shared/src/types.js";
const job: ReviewJob = {
  repoId: "102",
  installationId: "101",
  fullName: "demo/test",
  pr: 12,
  seq: "1",
  sha: "a".repeat(40),
  title: "test",
};
const base = {
  file: "src/test.ts",
  title: "Check units",
  line: 2,
  side: "RIGHT",
  category: "bug",
  severity: "medium",
  confidence: 0.9,
  message: "Return the advertised units.",
} as const;
const finding: Positioned = {
  ...base,
  fingerprint: "b".repeat(64),
};
function fake() {
  const tx = {
    repository: {
      findUnique: vi.fn().mockResolvedValue({
        active: true,
        installation: { active: true },
        installationId: "101",
        heads: [{ sha: job.sha }],
        settings: { value: {} },
      }),
    },
    review: {
      upsert: vi.fn().mockResolvedValue({ id: "rp", status: "running" }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({
        status: "staged",
        summary: "found",
        tokensIn: 14,
        tokensOut: 6,
        estimatedCost: 0.1,
        findings: [{ ...finding, suggestion: null }],
      }),
      update: vi.fn().mockResolvedValue({}),
    },
    modelCall: {
      deleteMany: vi.fn(),
      aggregate: vi.fn().mockResolvedValue({
        _sum: { tokensIn: 14, tokensOut: 6, reservedTokens: 50 },
      }),
      create: vi.fn(),
      updateMany: vi.fn(),
      findMany: vi.fn(),
    },
    reviewCheckpoint: {
      createMany: vi.fn(),
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    budgetNotice: {
      createMany: vi
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 }),
    },
    finding: {
      findMany: vi.fn().mockResolvedValue([finding]),
      deleteMany: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({}),
    },
  };
  const db = {
    ...tx,
    $transaction: async (
      call: ((t: typeof tx) => unknown) | [Promise<unknown>],
    ) => (typeof call === "function" ? call(tx) : Promise.all(call)),
  } as unknown as PrismaClient;
  return { tx, db };
}
describe("review persistence", () => {
  it("zeros only the rejected reservation while retaining its accounting row", async () => {
    const { db, tx } = fake();
    const call = {
      id: "one",
      reviewId: "rp",
      installationId: "101",
      requestKey: "key",
      kind: "summary" as const,
    };
    await store(db).release(call);
    expect(tx.modelCall.updateMany).toHaveBeenCalledWith({
      where: { ...call, status: { in: ["pending", "uncertain"] } },
      data: {
        status: "rejected",
        reservedTokens: 0,
        completedAt: expect.any(Date),
      },
    });
    expect(tx.review.update).not.toHaveBeenCalled();
  });
  it.each(["completed", "skipped"] as const)(
    "clears only this review's checkpoints when %s and prevents late recreation",
    async (status) => {
      const { db, tx } = fake(),
        s = store(db);
      await s.finish("rp", status, "done");
      expect(tx.reviewCheckpoint.deleteMany).toHaveBeenCalledWith({
        where: { reviewId: "rp" },
      });
      expect(tx.modelCall.deleteMany).not.toHaveBeenCalled();
      tx.modelCall.updateMany.mockResolvedValueOnce({ count: 1 });
      tx.review.update.mockResolvedValueOnce({ status });
      await s.settle(
        {
          id: "late",
          reviewId: "rp",
          installationId: "101",
          requestKey: "key",
          kind: "findings",
        },
        { input: 30, output: 4, cost: 0 },
        { findings: [] },
      );
      expect(tx.review.update).toHaveBeenCalledTimes(2);
      expect(tx.reviewCheckpoint.createMany).not.toHaveBeenCalled();
    },
  );
  it("keeps checkpoints after failure", async () => {
    const { db, tx } = fake();
    await store(db).finish("rp", "failed", "retry");
    expect(tx.reviewCheckpoint.deleteMany).not.toHaveBeenCalled();
  });
  it("settles a reservation only once and never overwrites a saved result", async () => {
    const { tx, db } = fake(),
      s = store(db);
    const call = {
      id: "one",
      reviewId: "rp",
      installationId: "101",
      requestKey: "key",
      kind: "repair" as const,
    };
    const usage = { input: 10, output: 3, cost: 0.001 };
    await s.reserve(call, 100);
    expect(tx.modelCall.create).toHaveBeenCalledWith({
      data: { ...call, status: "pending", reservedTokens: 100 },
    });
    tx.modelCall.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    await s.settle(call, usage, { findings: [] });
    await s.settle(call, usage, { findings: [] });
    expect(tx.review.update).toHaveBeenCalledOnce();
    expect(tx.reviewCheckpoint.createMany).toHaveBeenCalledOnce();
    expect(tx.modelCall.updateMany.mock.calls[0]![0]).toMatchObject({
      where: { ...call, status: { in: ["pending", "uncertain"] } },
      data: {
        reservedTokens: 0,
        tokensIn: 10,
        tokensOut: 3,
        status: "completed",
      },
    });
  });
  it("resolves settings, begins once per head and sums monthly usage", async () => {
    const { tx, db } = fake(),
      s = store(db, true);
    expect(await s.options(job)).toEqual({ active: true, config: {} });
    expect(await s.options({ ...job, sha: "b".repeat(40) })).toEqual({
      active: false,
      config: {},
    });
    expect(await s.begin(job)).toEqual({ id: "rp", done: false });
    tx.review.upsert.mockResolvedValueOnce({ id: "rp", status: "completed" });
    expect(await s.begin(job)).toEqual({ id: "rp", done: true });
    const now = new Date("2026-03-13T00:00:00Z");
    expect(await s.monthlyUsed(job, now)).toBe(70);
    expect(tx.modelCall.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          installationId: "101",
          createdAt: {
            gte: new Date("2026-03-01T00:00:00Z"),
            lt: new Date("2026-04-01T00:00:00Z"),
          },
        },
      }),
    );
    expect(await s.claimBudgetNotice(job, now)).toBe(true);
    expect(await s.claimBudgetNotice(job, now)).toBe(false);
    expect(await s.prior(job)).toEqual(new Set([finding.fingerprint]));
  });
  it("stages findings, restores a pending post, and reconciles existing comment IDs", async () => {
    const { tx, db } = fake(),
      s = store(db);
    const staged = await s.staged("rp");
    expect(staged?.items[0]?.fingerprint).toBe(finding.fingerprint);
    expect(staged?.stats.cost).toBe(0.1);
    await s.stage("rp", staged!.stats, staged!.items);
    expect(tx.review.update.mock.calls[0]![0].data).not.toHaveProperty(
      "tokensIn",
    );
    expect(tx.finding.deleteMany).toHaveBeenCalledTimes(1);
    await s.finish("rp", "completed", "found", {
      id: "23",
      comments: [
        {
          id: "55",
          path: finding.file,
          line: 2,
          side: "RIGHT",
          body: "<!-- reviewpilot-finding:" + finding.fingerprint + " -->",
        },
      ],
    });
    expect(tx.finding.updateMany).toHaveBeenCalledWith({
      where: { reviewId: "rp", fingerprint: finding.fingerprint },
      data: { githubCommentId: "55" },
    });
  });
});
