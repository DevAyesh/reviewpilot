import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { store } from "./store.js";
import { fingerprint, type Positioned } from "./review.js";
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
  fingerprint: fingerprint(base.file, base),
};
function fake() {
  const tx = {
    repository: {
      findUnique: vi
        .fn()
        .mockResolvedValue({
          active: true,
          installation: { active: true },
          installationId: "101",
          heads: [{ sha: job.sha }],
          settings: { value: {} },
        }),
    },
    review: {
      upsert: vi.fn().mockResolvedValue({ id: "rp", status: "running" }),
      aggregate: vi
        .fn()
        .mockResolvedValue({ _sum: { tokensIn: 14, tokensOut: 6 } }),
      findUniqueOrThrow: vi
        .fn()
        .mockResolvedValue({
          status: "staged",
          summary: "found",
          tokensIn: 14,
          tokensOut: 6,
          estimatedCost: 0.1,
          findings: [{ ...finding, suggestion: null }],
        }),
      update: vi.fn().mockResolvedValue({}),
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
    expect(await s.monthlyUsed(job, now)).toBe(20);
    expect(tx.review.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          repo: { installationId: "101" },
          startedAt: { gte: new Date("2026-03-01T00:00:00Z") },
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
