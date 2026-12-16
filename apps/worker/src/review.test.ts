import { describe, expect, it, vi } from "vitest";
import { MockGitHub } from "./github.js";
import {
  MockLLMProvider,
  findings,
  TokenBudget,
  type LLMProvider,
} from "./llm.js";
import {
  acceptable,
  inlineBody,
  runReview,
  type ReviewStore,
} from "./review.js";
import {
  Settings,
  type ReviewJob,
} from "../../../packages/shared/src/types.js";
import { prepare } from "./diff.js";
import files from "../../../fixtures/changed-files.json" with { type: "json" };
const signal = new AbortController().signal;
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
function memory(): ReviewStore {
  return {
    options: vi.fn(async () => ({ active: true, config: {} })),
    begin: vi.fn(async () => ({ id: "review-test", done: false })),
    monthlyUsed: vi.fn(async () => 0),
    claimBudgetNotice: vi.fn(async () => true),
    prior: vi.fn(async () => new Set<string>()),
    staged: vi.fn(async () => null),
    stage: vi.fn(async () => {}),
    finish: vi.fn(async () => {}),
  };
}
describe("review job", () => {
  it("posts one COMMENT containing mapped findings, summary and skipped files", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      send = vi.spyOn(gh, "comment");
    await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[1]).toContain("assets/icon.png (ignored)");
    expect(send.mock.calls[0]?.[2]).toMatchObject([
      { file: "src/invoice.ts", line: 8, side: "RIGHT" },
    ]);
    expect(db.stage).toHaveBeenCalledTimes(1);
    expect(db.finish).toHaveBeenCalledWith(
      "review-test",
      "completed",
      expect.any(String),
      expect.objectContaining({ id: expect.stringMatching(/^\d+$/) }),
    );
  });
  it("does not post a finding with a previous fingerprint", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      send = vi.spyOn(gh, "comment");
    await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
    const first = send.mock.calls[0]?.[2][0];
    expect(first).toBeDefined();
    db.prior = async () => new Set([first!.fingerprint]);
    db.begin = async () => ({ id: "second-review", done: false });
    await runReview(
      { ...job, sha: "b".repeat(40) },
      gh,
      db,
      new MockLLMProvider(),
      limits,
      signal,
    );
    expect(send.mock.calls[1]?.[2]).toHaveLength(0);
  });
  it("does not review stale commits, drafts or disabled repos", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      send = vi.spyOn(gh, "comment");
    vi.spyOn(gh, "pull").mockResolvedValueOnce({
      sha: "b".repeat(40),
      title: "stale",
      body: "",
      draft: false,
      closed: false,
      bot: false,
    });
    await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
    expect(db.finish).toHaveBeenCalledWith(
      "review-test",
      "skipped",
      expect.stringMatching(/Superseded/),
    );
    db.options = async () => ({ active: false, config: {} });
    await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
    expect(send).not.toHaveBeenCalled();
  });
  it("honors token budget with a single short notice", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      send = vi.spyOn(gh, "comment");
    db.monthlyUsed = async () => 100_000;
    await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
    db.claimBudgetNotice = async () => false;
    await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[1]).toContain("token budget");
  });
  it("filters wrong sides, low confidence and categories, guards suggestions", () => {
    const chunk = prepare(files, {
      maxFiles: 20,
      maxLines: 20,
      maxTokens: 5000,
      ignore: [],
    }).chunks.find((x) => x.file === "src/invoice.ts")!;
    const row = {
      line: 8,
      side: "RIGHT",
      category: "bug",
      severity: "medium",
      confidence: 0.9,
      title: "test",
      message: "message",
      suggestion: "\x60\x60\x60",
    } as const;
    const settings = Settings.parse({});
    expect(acceptable(chunk, { ...row, line: 7 }, settings)).toBeUndefined();
    expect(
      acceptable(chunk, { ...row, confidence: 0.5 }, settings),
    ).toBeUndefined();
    expect(
      acceptable(chunk, { ...row, side: "LEFT", line: 24 }, settings),
    ).toBeUndefined();
    expect(
      acceptable(chunk, row, Settings.parse({ categories: ["testing"] })),
    ).toBeUndefined();
    const one = acceptable(chunk, row, settings)!;
    expect(one.suggestion).toBeNull();
    expect(inlineBody(one)).toContain(one.fingerprint);
  });
  it("repairs bad JSON once, fails repeated invalid output, and avoids an expensive call after budget is spent", async () => {
    const llm: LLMProvider = {
      complete: vi
        .fn()
        .mockResolvedValueOnce({ text: "bad", input: 1, output: 1 })
        .mockResolvedValueOnce({
          text: '{"findings":[]}',
          input: 1,
          output: 1,
        }),
    };
    expect(await findings(llm, "{}", new TokenBudget(6000), signal)).toEqual(
      [],
    );
    expect(llm.complete).toHaveBeenCalledTimes(2);
    const bad: LLMProvider = {
      complete: vi.fn().mockResolvedValue({ text: "bad", input: 1, output: 1 }),
    };
    await expect(
      findings(bad, "{}", new TokenBudget(6000), signal),
    ).rejects.toThrow("Invalid review response");
    expect(
      await findings(llm, "{}", new TokenBudget(10), signal),
    ).toBeUndefined();
  });
  it("reconciles a posted review rather than publishing it again during a retry", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      send = vi.spyOn(gh, "comment");
    db.finish = vi
      .fn()
      .mockRejectedValueOnce(new Error("database restart"))
      .mockResolvedValue(undefined);
    await expect(
      runReview(job, gh, db, new MockLLMProvider(), limits, signal),
    ).rejects.toThrow("database restart");
    db.staged = async () => ({
      stats: { summary: "Recover from posting", input: 1, output: 1, cost: 0 },
      items: [],
    });
    await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("QA regressions", () => {
  it("does not claim a monthly budget notice for a small per-review limit", async () => {
    const gh = new MockGitHub();
    const db = memory();
    await runReview(
      job,
      gh,
      db,
      new MockLLMProvider(),
      { ...limits, maxTokens: 2400 },
      signal,
    );
    expect(db.claimBudgetNotice).not.toHaveBeenCalled();
    expect(db.stage).toHaveBeenCalledTimes(1);
  });

  it("honors a dashboard disable before posting a queued review", async () => {
    const gh = new MockGitHub();
    const db = memory();
    db.options = vi
      .fn()
      .mockResolvedValueOnce({ active: true, config: {} })
      .mockResolvedValue({ active: true, config: { enabled: false } });
    const send = vi.spyOn(gh, "comment");
    await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
    expect(send).not.toHaveBeenCalled();
    expect(db.finish).toHaveBeenCalledWith(
      "review-test",
      "skipped",
      expect.stringMatching(/disabled/),
    );
  });

  it("does not post when a PR closes after analysis starts", async () => {
    const gh = new MockGitHub();
    const db = memory();
    const open = await gh.pull(job, signal);
    vi.spyOn(gh, "pull")
      .mockImplementationOnce(async () => ({ ...open, closed: false }))
      .mockImplementationOnce(async () => ({ ...open, closed: true }));
    const send = vi.spyOn(gh, "comment");
    await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
    expect(send).not.toHaveBeenCalled();
    expect(db.finish).toHaveBeenCalledWith(
      "review-test",
      "skipped",
      expect.stringMatching(/closed/),
    );
  });

  it("does not ask the model for a summary or claim review coverage when every file is ignored", async () => {
    const gh = new MockGitHub();
    const db = memory();
    db.options = async () => ({ active: true, config: { ignore: ["**/*"] } });
    const llm = new MockLLMProvider();
    const complete = vi.spyOn(llm, "complete");
    const send = vi.spyOn(gh, "comment");
    await runReview(job, gh, db, llm, limits, signal);
    expect(complete).not.toHaveBeenCalled();
    expect(send.mock.calls[0]?.[1]).toContain("No changed lines were reviewed");
    expect(send.mock.calls[0]?.[1]).not.toContain("changes invoice");
  });
});

it("uses a low-risk mock summary when configured categories exclude the invoice finding", async () => {
  const gh = new MockGitHub();
  const db = memory();
  db.options = async () => ({
    active: true,
    config: { categories: ["testing"] },
  });
  const send = vi.spyOn(gh, "comment");
  await runReview(job, gh, db, new MockLLMProvider(), limits, signal);
  expect(send.mock.calls[0]?.[2]).toEqual([]);
  expect(send.mock.calls[0]?.[1]).toContain("Risk: **low**");
  expect(send.mock.calls[0]?.[1]).not.toContain("Check the unit");
});

it("keeps malformed responses local to a chunk and accounts for their tokens", async () => {
  const gh = new MockGitHub();
  const db = memory();
  const complete = vi
    .fn()
    .mockResolvedValue({ text: "not JSON", input: 7, output: 2 });
  const send = vi.spyOn(gh, "comment");
  await runReview(
    job,
    gh,
    db,
    { complete },
    { ...limits, maxFiles: 1 },
    signal,
  );
  expect(complete).toHaveBeenCalledTimes(2);
  expect(db.stage).toHaveBeenCalledWith(
    "review-test",
    expect.objectContaining({ input: 14, output: 4 }),
    [],
  );
  expect(send.mock.calls[0]?.[1]).toContain("invalid model output");
});
