import { describe, expect, it, vi } from "vitest";
import OpenAI from "openai";
import { MockGitHub } from "./github.js";
import { digest } from "./checkpoints.js";
import { memoryCalls } from "../../../fixtures/checkpoint-store.js";
import {
  MockLLMProvider,
  monthlyMinimum,
  promptTokens,
  SUMMARY_PROMPT_V1,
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
  type Finding,
  type ReviewJob,
} from "../../../packages/shared/src/types.js";
import { chunksFor, parsePatch, prepare } from "./diff.js";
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
    ...memoryCalls(),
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
describe("resumable reviews", () => {
  it("releases repeated 429 reservations and counts only successful calls", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      llm = new MockLLMProvider();
    const error = new OpenAI.RateLimitError(429, {}, "limited", new Headers());
    const complete = vi
      .spyOn(llm, "complete")
      .mockRejectedValueOnce(error)
      .mockRejectedValueOnce(error);
    const usage = async () =>
      (await db.resume("review-test", job.installationId)).used;
    db.monthlyUsed = usage;
    const run = () =>
      runReview(
        job,
        gh,
        db,
        llm,
        { ...limits, maxFiles: 1, maxTokens: 1600, monthly: 1600 },
        signal,
      );
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(run()).rejects.toBe(error);
      expect(await usage()).toBe(0);
    }
    await run();
    expect(complete).toHaveBeenCalledTimes(4);
    expect(db.release).toHaveBeenCalledTimes(2);
    const settled = vi.mocked(db.settle).mock.calls;
    expect(settled.map(([call]) => call.kind)).toEqual(["findings", "summary"]);
    expect(await usage()).toBe(
      settled.reduce((total, [, u]) => total + u.input + u.output, 0),
    );
  });
  it.each([400, 401, 403, 404])(
    "releases an explicit provider rejection (%i)",
    async (status) => {
      const db = memory(),
        llm = new MockLLMProvider();
      const error = OpenAI.APIError.generate(
        status,
        {},
        "rejected",
        new Headers(),
      );
      vi.spyOn(llm, "complete").mockRejectedValueOnce(error);
      await expect(
        runReview(job, new MockGitHub(), db, llm, limits, signal),
      ).rejects.toBe(error);
      expect(db.release).toHaveBeenCalledWith(
        vi.mocked(db.reserve).mock.calls[0]![0],
      );
      expect(db.settle).not.toHaveBeenCalled();
    },
  );
  it.each([
    new OpenAI.APIConnectionTimeoutError(),
    new OpenAI.APIUserAbortError(),
    new OpenAI.APIConnectionError({}),
    Object.assign(new Error("non-provider failure"), { status: 429 }),
    OpenAI.APIError.generate(409, {}, "conflict", new Headers()),
    OpenAI.APIError.generate(422, {}, "unclassified", new Headers()),
    OpenAI.APIError.generate(408, {}, "timeout", new Headers()),
    OpenAI.APIError.generate(503, {}, "unavailable", new Headers()),
  ])("retains the full reservation after $name", async (error) => {
    const db = memory(),
      llm = new MockLLMProvider();
    vi.spyOn(llm, "complete").mockRejectedValueOnce(error);
    await expect(
      runReview(job, new MockGitHub(), db, llm, limits, signal),
    ).rejects.toBe(error);
    const reserved = vi.mocked(db.reserve).mock.calls[0]![1];
    expect(reserved).toBeGreaterThan(0);
    expect((await db.resume("review-test", job.installationId)).used).toBe(
      reserved,
    );
    expect(db.release).not.toHaveBeenCalled();
    expect(db.settle).not.toHaveBeenCalled();
  });
  it("resumes at repair after an invalid response and keys on both prompts", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      llm = new MockLLMProvider();
    const controller = new AbortController();
    const complete = vi
      .spyOn(llm, "complete")
      .mockImplementationOnce(async () => {
        controller.abort();
        return { text: "invalid", input: 12, output: 3 };
      });
    const options = { ...limits, maxFiles: 1 };
    await expect(
      runReview(job, gh, db, llm, options, controller.signal),
    ).rejects.toThrow();
    await runReview(job, gh, db, llm, options, signal);
    const [prompt, input, maxOutput] = complete.mock.calls[0]!;
    const repair = complete.mock.calls[1]![0];
    expect(repair).toContain("Repair:");
    const calls = vi.mocked(db.reserve).mock.calls.map(([call]) => call);
    expect(calls.map((c) => c.kind)).toEqual(["findings", "repair", "summary"]);
    const { file, diff } = JSON.parse(input);
    const scope = digest([
      job.installationId,
      llm.modelKey,
      Settings.parse({}),
    ]);
    const key = digest([
      scope,
      "findings-v1",
      prompt,
      repair.slice(prompt.length),
      maxOutput,
      digest([file, diff]),
      input,
    ]);
    expect(calls[0]?.requestKey).toBe(key);
    expect(calls[1]?.requestKey).toBe(key);
  });
  it("settles a response arriving at timeout and resumes with the next chunk", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      llm = new MockLLMProvider();
    const controller = new AbortController();
    const complete = vi
      .spyOn(llm, "complete")
      .mockImplementationOnce(async () => {
        controller.abort();
        return { text: '{"findings":[]}', input: 30, output: 5 };
      });
    await expect(
      runReview(job, gh, db, llm, limits, controller.signal),
    ).rejects.toThrow();
    expect(db.settle).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "findings" }),
      { input: 30, output: 5, cost: 0 },
      { findings: [] },
    );
    await runReview(job, gh, db, llm, limits, signal);
    expect(complete).toHaveBeenCalledTimes(4);
    expect(complete.mock.calls[1]![1]).not.toBe(complete.mock.calls[0]![1]);
    expect(db.stage).toHaveBeenCalledOnce();
  });
  it("publishes cached findings and summary after staging fails even at zero monthly balance", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      llm = new MockLLMProvider();
    const complete = vi.spyOn(llm, "complete");
    const send = vi.spyOn(gh, "comment");
    vi.mocked(db.stage).mockRejectedValueOnce(new Error("stage failed"));
    await expect(runReview(job, gh, db, llm, limits, signal)).rejects.toThrow(
      "stage failed",
    );
    expect(complete).toHaveBeenCalledTimes(4);
    db.monthlyUsed = async () => limits.monthly;
    await runReview(job, gh, db, llm, limits, signal);
    expect(complete).toHaveBeenCalledTimes(4);
    expect(db.claimBudgetNotice).not.toHaveBeenCalled();
    expect(send.mock.calls[0]![1]).toContain("changes invoice total");
    expect(send.mock.calls[0]![2]).toHaveLength(1);
  });
  it("charges invalid, repair and invalid summary separately without replaying them", async () => {
    const gh = new MockGitHub(),
      db = memory();
    const complete = vi
      .fn<LLMProvider["complete"]>()
      .mockResolvedValueOnce({ text: "bad", input: 11, output: 2 })
      .mockResolvedValueOnce({ text: '{"findings":[]}', input: 12, output: 3 })
      .mockResolvedValueOnce({ text: "bad summary", input: 13, output: 4 });
    const run = () =>
      runReview(
        job,
        gh,
        db,
        { modelKey: "fixture", complete },
        { ...limits, maxFiles: 1, inputRate: 1, outputRate: 2 },
        signal,
      );
    vi.mocked(db.stage).mockRejectedValueOnce(new Error("stage failed"));
    await expect(run()).rejects.toThrow("stage failed");
    await run();
    expect(complete).toHaveBeenCalledTimes(3);
    const calls = vi.mocked(db.settle).mock.calls;
    expect(
      calls.map(([call, usage, result]) => [call.kind, usage.cost, result]),
    ).toEqual([
      ["findings", 0.000015, null],
      ["repair", 0.000018, { findings: [] }],
      ["summary", 0.000021, null],
    ]);
    expect(new Set(calls.map(([call]) => call.id)).size).toBe(3);
  });
  it("retains an uncertain reservation after a failed settlement without paying for a repair", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      llm = new MockLLMProvider();
    const complete = vi.spyOn(llm, "complete");
    vi.mocked(db.settle).mockRejectedValueOnce(new Error("write failed"));
    const run = () =>
      runReview(job, gh, db, llm, { ...limits, maxTokens: 1500 }, signal);
    await expect(run()).rejects.toThrow("write failed");
    await run();
    expect(complete).toHaveBeenCalledOnce();
    expect(db.reserve).toHaveBeenCalledOnce();
    expect(db.settle).toHaveBeenCalledOnce();
  });
  it.each(["model", "settings", "diff", "metadata"])(
    "invalidates saved results after a %s change",
    async (change) => {
      const gh = new MockGitHub(),
        db = memory(),
        llm = new MockLLMProvider();
      const complete = vi.spyOn(llm, "complete");
      const provider = {
        complete: llm.complete.bind(llm),
        modelKey: "fixture",
      };
      const options = { ...limits, maxFiles: 1 };
      vi.mocked(db.stage).mockRejectedValueOnce(new Error("stage failed"));
      await expect(
        runReview(job, gh, db, provider, options, signal),
      ).rejects.toThrow("stage failed");
      if (change === "model") provider.modelKey = "other";
      if (change === "settings")
        db.options = async () => ({ active: true, config: { maxComments: 2 } });
      if (change === "diff")
        vi.spyOn(gh, "files").mockResolvedValue([
          {
            path: "src/deleted.ts",
            status: "removed",
            patch: "@@ -1 +0,0 @@\n-changed();",
          },
        ]);
      const current =
        change === "metadata" ? { ...job, title: "different title" } : job;
      await runReview(current, gh, db, provider, options, signal);
      expect(complete).toHaveBeenCalledTimes(4);
    },
  );
});
describe("finding fingerprints", () => {
  const file = { path: "src/test.ts", status: "modified" };
  const settings = Settings.parse({});
  const row = {
    line: 2,
    side: "RIGHT",
    category: "bug",
    severity: "medium",
    confidence: 0.9,
    title: "Check units",
    message: "Convert cents to dollars.",
  } as const;
  const patch =
    "@@ -1,3 +1,3 @@\n before();\n-old();\n+return cents;\n after();";
  function identify(diff: string, finding: Finding = row) {
    const chunk = chunksFor(file, parsePatch(diff))[0]!;
    return acceptable(chunk, finding, settings)!.fingerprint;
  }
  it("survives shifts, rewording and whitespace, but tracks all three lines", () => {
    const original = identify(patch);
    expect(original).toMatch(/^[a-f0-9]{64}$/);
    expect(
      identify(
        patch.replace("+1,3", "+9,3").replace("+return ", "+  return   "),
        {
          ...row,
          line: 10,
          message: "The result is still in cents.",
        },
      ),
    ).toBe(original);
    for (const token of ["before", "cents", "after"]) {
      expect(identify(patch.replace(token, token.toUpperCase()))).not.toBe(
        original,
      );
    }
    expect(identify(patch.replace("old()", "other()"))).toBe(original);
  });
  it("keeps missing neighbours distinct from blank lines and skips opposite-side changes", () => {
    const left = { ...row, side: "LEFT" as const };
    const single = "@@ -2 +2 @@\n-old();\n+new();";
    expect(identify(single, left)).toBe(
      identify(single.replace("new", "other"), left),
    );
    expect(identify(single, left)).not.toBe(
      identify("@@ -1,2 +2 @@\n-\n-old();\n+new();", left),
    );
  });
  it("uses consistent neighbours at overlapping chunk edges", () => {
    const chunks = chunksFor(
      file,
      parsePatch("@@ -0,0 +1,6 @@\n+a\n+b\n+c\n+d\n+e\n+f"),
      1,
    );
    const ids = chunks
      .slice(0, 2)
      .map(
        (chunk) =>
          acceptable(chunk, { ...row, line: 4 }, settings)!.fingerprint,
      );
    expect(ids[0]).toBe(ids[1]);
  });
});
describe("review job", () => {
  it("redacts before clipping the summary digest and keeps UTF-8 intact", async () => {
    const gh = new MockGitHub();
    const secret = "ghp_" + "x".repeat(32);
    vi.spyOn(gh, "files").mockResolvedValue([
      {
        path: "a.ts",
        status: "added",
        patch:
          "@@ -0,0 +1 @@\n+" +
          "a".repeat(372) +
          " " +
          secret +
          "日".repeat(100),
      },
    ]);
    const llm = new MockLLMProvider();
    const complete = vi.spyOn(llm, "complete");
    await runReview(
      { ...job, title: "a".repeat(246) + " " + secret },
      gh,
      memory(),
      llm,
      limits,
      signal,
    );
    const [system, input] = complete.mock.calls[1]!;
    expect(system).toBe(SUMMARY_PROMPT_V1);
    const { diffDigest } = JSON.parse(input);
    expect(diffDigest).toContain("a.ts");
    expect(diffDigest).toContain("[redacted]");
    expect(diffDigest).not.toContain("\uFFFD");
    expect(Buffer.byteLength(diffDigest)).toBeGreaterThan(397);
    expect(Buffer.byteLength(diffDigest)).toBeLessThanOrEqual(400);
    for (const [, data] of complete.mock.calls)
      expect(data).not.toContain("ghp_");
  });
  it("shares digest space across files and puts changes before bulky context", async () => {
    const gh = new MockGitHub();
    vi.spyOn(gh, "files").mockResolvedValue([
      {
        path: "large.ts",
        status: "modified",
        patch:
          "@@ -1,2 +1,2 @@\n " + "context".repeat(400) + "\n-old();\n+first();",
      },
      { path: "small.ts", status: "added", patch: "@@ -0,0 +1 @@\n+second();" },
    ]);
    const llm = new MockLLMProvider();
    const complete = vi.spyOn(llm, "complete");
    await runReview(job, gh, memory(), llm, limits, signal);
    const { diffDigest } = JSON.parse(complete.mock.calls.at(-1)![1]);
    expect(diffDigest).toContain("first();");
    expect(diffDigest).toContain("second();");
    expect(
      Buffer.byteLength(diffDigest.split("\nsmall.ts")[0]),
    ).toBeLessThanOrEqual(400);
  });
  it("reserves summary capacity and excludes chunks skipped for budget", async () => {
    const gh = new MockGitHub();
    vi.spyOn(gh, "files").mockResolvedValue(
      Array.from({ length: 8 }, (_, i) => ({
        path: "file" + i + ".ts",
        status: "added",
        patch: "@@ -0,0 +1 @@\n+run();",
      })),
    );
    const complete = vi.fn<LLMProvider["complete"]>(async (system) =>
      system === SUMMARY_PROMPT_V1
        ? {
            text: '{"changed":"Added calls.","risk":"low","concerns":[]}',
            input: 200,
            output: 20,
          }
        : { text: '{"findings":[]}', input: 300, output: 500 },
    );
    const send = vi.spyOn(gh, "comment");
    await runReview(
      job,
      gh,
      memory(),
      { complete, modelKey: "test" },
      { ...limits, monthly: 3000 },
      signal,
    );
    expect(complete).toHaveBeenCalledTimes(3);
    const [system, input, output] = complete.mock.calls[2]!;
    expect(system).toBe(SUMMARY_PROMPT_V1);
    expect(promptTokens(system, input) + output).toBeLessThanOrEqual(1400);
    expect(JSON.parse(input)).toMatchObject({
      skipped: 6,
      diffDigest: expect.stringContaining("file1.ts"),
    });
    expect(input).not.toContain("file2.ts");
    expect(send.mock.calls[0]?.[1]).toContain("Added calls.");
  });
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
  it("can review and summarize a small change at the monthly minimum", async () => {
    const gh = new MockGitHub();
    const db = memory();
    const llm = new MockLLMProvider();
    const complete = vi.spyOn(llm, "complete");
    await runReview(
      job,
      gh,
      db,
      llm,
      { ...limits, monthly: monthlyMinimum },
      signal,
    );
    expect(db.claimBudgetNotice).not.toHaveBeenCalled();
    expect(complete.mock.calls.at(-1)?.[0]).toBe(SUMMARY_PROMPT_V1);
  });
  it("honors token budget with a single short notice", async () => {
    const gh = new MockGitHub(),
      db = memory(),
      send = vi.spyOn(gh, "comment");
    db.monthlyUsed = async () => limits.monthly - monthlyMinimum + 1;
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
    { complete, modelKey: "test" },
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
