import { describe, expect, it, vi } from "vitest";
import { queueNamesFor } from "../../../packages/shared/src/queues.js";
import type { ReviewJob } from "../../../packages/shared/src/types.js";
import { MockGitHub } from "./github.js";
import { memoryCalls } from "../../../fixtures/checkpoint-store.js";
import { MockLLMProvider } from "./llm.js";
import { runReview, type ReviewStore } from "./review.js";

const job: ReviewJob = {
  repoId: "102",
  installationId: "101",
  fullName: "demo/example",
  pr: 12,
  sha: "a".repeat(40),
  seq: "1",
  title: "Invoice update",
};
const limits = {
  maxFiles: 20,
  maxLines: 30,
  maxTokens: 24_000,
  monthly: 100_000,
  inputRate: 0,
  outputRate: 0,
};
const signal = new AbortController().signal;
function memory(used = 0): ReviewStore {
  return {
    ...memoryCalls(),
    options: vi.fn(async () => ({ active: true, config: {} })),
    begin: vi.fn(async () => ({ id: "review-test", done: false })),
    monthlyUsed: vi.fn(async () => used),
    claimBudgetNotice: vi.fn(async () => true),
    prior: vi.fn(async () => new Set<string>()),
    staged: vi.fn(async () => null),
    stage: vi.fn(async () => {}),
    finish: vi.fn(async () => {}),
  };
}

describe("dry-run reviews", () => {
  it("previews bounded metadata without posting or staging, then permits live review of the same head", async () => {
    const db = memory(),
      gh = new MockGitHub(),
      llm = new MockLLMProvider();
    const send = vi.spyOn(gh, "comment"),
      previous = vi.spyOn(gh, "previous");
    const pull = vi.spyOn(gh, "pull"),
      files = vi.spyOn(gh, "files");
    const preview = vi.fn();
    await runReview(job, gh, db, llm, limits, signal, preview);
    expect(pull).toHaveBeenCalledTimes(2);
    expect(files).toHaveBeenCalledOnce();
    expect(preview).toHaveBeenCalledWith({
      status: "completed",
      findingCount: 1,
      findingsBySeverity: { info: 0, low: 0, medium: 1, high: 0, critical: 0 },
      tokensIn: expect.any(Number),
      tokensOut: expect.any(Number),
      estimatedCost: 0,
      reviewedChunks: expect.any(Number),
      skippedFilesOrPortions: expect.any(Number),
    });
    for (const fn of [
      db.begin,
      db.resume,
      db.reserve,
      db.settle,
      db.staged,
      db.stage,
      db.finish,
      db.claimBudgetNotice,
      send,
      previous,
    ])
      expect(fn).not.toHaveBeenCalled();
    await runReview(job, gh, db, llm, limits, signal);
    expect(send).toHaveBeenCalledOnce();
  });

  it("does not claim the real budget notice or write GitHub when the budget is depleted", async () => {
    const db = memory(limits.monthly),
      gh = new MockGitHub();
    const send = vi.spyOn(gh, "comment"),
      llm = new MockLLMProvider();
    const complete = vi.spyOn(llm, "complete"),
      preview = vi.fn();
    await runReview(job, gh, db, llm, limits, signal, preview);
    expect(preview).toHaveBeenCalledWith({
      status: "skipped",
      reason: expect.stringContaining("monthly token budget"),
    });
    for (const fn of [
      db.claimBudgetNotice,
      db.begin,
      db.finish,
      send,
      complete,
    ])
      expect(fn).not.toHaveBeenCalled();
  });

  it("separates both event and review jobs from posting-enabled consumers", () => {
    const liveQueues = Object.values(queueNamesFor(false));
    const dryQueues = Object.values(queueNamesFor(true));
    expect(dryQueues).toHaveLength(liveQueues.length);
    expect(dryQueues.some((name) => liveQueues.includes(name))).toBe(false);
  });
});
