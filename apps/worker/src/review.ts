import { createHash } from "node:crypto";
import {
  mergeSettings,
  severities,
  type Finding,
  type ReviewJob,
  type Settings,
} from "../../../packages/shared/src/types.js";
import { prepare, type ChangedFile, type Chunk } from "./diff.js";
import { digest, Journal, type CallStore } from "./checkpoints.js";
import {
  diffDigest,
  findings,
  InvalidReviewResponse,
  monthlyMinimum,
  reviewInput,
  summary,
  summaryReserve,
  TokenBudget,
  type LLMProvider,
} from "./llm.js";
export type Positioned = Finding & { file: string; fingerprint: string };
export type Posted = {
  id: string;
  comments: Array<{
    path: string;
    line: number | null;
    side: string;
    body: string;
    id: string;
  }>;
};
export interface GitHubReview {
  pull(
    job: ReviewJob,
    signal: AbortSignal,
  ): Promise<{
    sha: string;
    title: string;
    body: string;
    draft: boolean;
    closed: boolean;
    bot: boolean;
  }>;
  files(job: ReviewJob, signal: AbortSignal): Promise<ChangedFile[]>;
  config(job: ReviewJob, signal: AbortSignal): Promise<unknown>;
  previous(
    job: ReviewJob,
    marker: string,
    signal: AbortSignal,
  ): Promise<Posted | null>;
  comment(
    job: ReviewJob,
    body: string,
    items: Positioned[],
    signal: AbortSignal,
  ): Promise<Posted>;
}
type Stats = { summary: string; input: number; output: number; cost: number };
export interface ReviewStore extends CallStore {
  options(job: ReviewJob): Promise<{ active: boolean; config: unknown }>;
  begin(job: ReviewJob): Promise<{ id: string; done: boolean }>;
  monthlyUsed(job: ReviewJob, now: Date): Promise<number>;
  claimBudgetNotice(job: ReviewJob, now: Date): Promise<boolean>;
  prior(job: ReviewJob): Promise<Set<string>>;
  staged(id: string): Promise<{ stats: Stats; items: Positioned[] } | null>;
  stage(id: string, stats: Stats, items: Positioned[]): Promise<void>;
  finish(
    id: string,
    status: "completed" | "skipped" | "failed",
    note: string,
    posted?: Posted,
  ): Promise<void>;
}
export type Limits = {
  maxFiles: number;
  maxLines: number;
  maxTokens: number;
  monthly: number;
  inputRate: number;
  outputRate: number;
};
function fingerprint(chunk: Chunk, f: Finding) {
  // Overlapping chunks can end mid-context. Use the same side of the full hunk.
  const coordinate = f.side === "RIGHT" ? "next" : "old";
  const context = [-1, 0, 1].map((offset) => {
    const line = chunk.hunk.find((l) => l[coordinate] === f.line + offset);
    return line?.text.trim().replace(/\s+/g, " ") ?? null;
  });
  return createHash("sha256")
    .update(JSON.stringify([chunk.file, f.side, f.category, context]))
    .digest("hex");
}
export function acceptable(
  chunk: Chunk,
  row: Finding,
  settings: Settings,
): Positioned | undefined {
  if (
    row.confidence < 0.75 ||
    !settings.categories.includes(row.category) ||
    severities.indexOf(row.severity) < severities.indexOf(settings.minSeverity)
  )
    return;
  const match = chunk.lines.find((l) =>
    row.side === "RIGHT"
      ? l.kind === "add" && l.next === row.line
      : l.kind === "delete" && l.old === row.line,
  );
  if (!match) return;
  // Only format a single replacement on a real added line.
  const code = row.suggestion?.replace(/\p{Bidi_Control}/gu, "");
  const suggestion =
    row.side === "RIGHT" && code && !/[\r\n]|\x60\x60\x60/.test(code)
      ? code
      : null;
  return {
    ...row,
    suggestion,
    file: chunk.file,
    fingerprint: fingerprint(chunk, row),
  };
}
export function clean(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/@/g, "@\u200b")
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, "");
}
export function inlineBody(f: Positioned) {
  return (
    "**" +
    clean(f.title) +
    "** (" +
    f.severity +
    " · " +
    f.category +
    ")\n\n" +
    clean(f.message) +
    (f.suggestion
      ? "\n\n\x60\x60\x60suggestion\n" + f.suggestion + "\n\x60\x60\x60"
      : "") +
    "\n\n<!-- reviewpilot-finding:" +
    f.fingerprint +
    " -->"
  );
}
export type DryRunResult =
  | { status: "skipped"; reason: string }
  | {
      status: "completed";
      findingCount: number;
      findingsBySeverity: Record<(typeof severities)[number], number>;
      tokensIn: number;
      tokensOut: number;
      estimatedCost: number;
      reviewedChunks: number;
      skippedFilesOrPortions: number;
    };
export async function runReview(
  job: ReviewJob,
  gh: GitHubReview,
  db: ReviewStore,
  llm: LLMProvider & { modelKey: string },
  limits: Limits,
  signal: AbortSignal,
  dryRun?: (result: DryRunResult) => void,
  onProgress?: () => void,
) {
  // Do not reserve the unique live review row for this PR head in dry-run mode.
  const begin = dryRun ? { id: "", done: false } : await db.begin(job);
  if (begin.done) return;
  const id = begin.id,
    marker = "<!-- reviewpilot-run:" + id + " -->";
  const skip = async (reason: string) => {
    if (dryRun) dryRun({ status: "skipped", reason });
    else await db.finish(id, "skipped", reason);
  };
  const stopReason = async () => {
    signal.throwIfAborted();
    const latest = await gh.pull(job, signal);
    if (latest.sha !== job.sha || latest.draft || latest.closed || latest.bot) {
      return "Superseded, closed, draft, or bot-authored pull request";
    }
    const current = await db.options(job);
    if (!current.active || !mergeSettings(current.config, {}).enabled) {
      return "Repository disabled or uninstalled";
    }
  };
  const publish = async (stats: Stats, items: Positioned[]) => {
    const already = await gh.previous(job, marker, signal);
    if (already) {
      await db.finish(id, "completed", stats.summary, already);
      return;
    }
    const reason = await stopReason();
    if (reason) {
      await skip(reason);
      return;
    }
    signal.throwIfAborted();
    const posted = await gh.comment(
      job,
      stats.summary + "\n\n" + marker,
      items,
      signal,
    );
    await db.finish(id, "completed", stats.summary, posted);
  };
  const selected = await db.options(job);
  if (!selected.active || !mergeSettings(selected.config, {}).enabled) {
    await skip("Repository disabled or uninstalled");
    return;
  }
  const staged = dryRun ? null : await db.staged(id);
  if (staged) {
    await publish(staged.stats, staged.items);
    return;
  }
  const pr = await gh.pull(job, signal);
  if (pr.sha !== job.sha || pr.draft || pr.closed || pr.bot) {
    await skip("Superseded, closed, draft, or bot-authored pull request");
    return;
  }
  let config: unknown,
    configNotice = "";
  try {
    config = await gh.config(job, signal);
  } catch (e) {
    if (e instanceof InvalidRepoConfig) {
      config = {};
      configNotice = "\n\nInvalid repository config; dashboard settings used.";
    } else throw e;
  }
  let settings: Settings;
  try {
    settings = mergeSettings(selected.config, config);
  } catch {
    settings = mergeSettings(selected.config, {});
    configNotice = "\n\nInvalid repository config; dashboard settings used.";
  }
  if (!settings.enabled) {
    await skip("Reviewing is disabled");
    return;
  }
  const now = new Date();
  const monthlyRemaining = limits.monthly - (await db.monthlyUsed(job, now));
  const history = dryRun ? undefined : await db.resume(id, job.installationId);
  const lowMonthly = monthlyRemaining < monthlyMinimum;
  const available = lowMonthly
    ? 0
    : Math.max(
        0,
        Math.min(limits.maxTokens - (history?.used ?? 0), monthlyRemaining),
      );
  const budgetNotice = async () => {
    const reason = await stopReason();
    if (reason) {
      await skip(reason);
      return;
    }
    const note =
      "ReviewPilot skipped this run because the remaining monthly token budget is too low.";
    if (!dryRun && (await db.claimBudgetNotice(job, now))) {
      signal.throwIfAborted();
      await gh.comment(job, note + "\n\n" + marker, [], signal);
    }
    await skip(note);
  };
  if (lowMonthly && !history?.results.size) return budgetNotice();
  const files = await gh.files(job, signal);
  const { chunks, skipped } = prepare(files, {
    maxFiles: limits.maxFiles,
    maxLines: limits.maxLines,
    // Keep the selection stable as paid calls reduce the remaining budget.
    maxTokens: limits.maxTokens,
    ignore: settings.ignore,
  });
  const journal =
    history &&
    new Journal(
      db,
      id,
      job.installationId,
      limits,
      history,
      digest([job.installationId, llm.modelKey, settings]),
      onProgress,
    );
  const budget = new TokenBudget(available, journal),
    unique = new Map<string, Positioned>(),
    prior = await db.prior(job),
    skippedSet = new Set(skipped);
  const reviewed: Chunk[] = [];
  // Let the first review run even on a small budget, then protect the summary.
  const reserve = summaryReserve(available);
  for (const chunk of chunks) {
    signal.throwIfAborted();
    let result: Finding[] | undefined;
    try {
      result = await findings(
        llm,
        reviewInput(chunk, pr, settings),
        budget,
        signal,
        reviewed.length ? reserve : 0,
        digest([chunk.file, chunk.rendered]),
      );
    } catch (error) {
      if (!(error instanceof InvalidReviewResponse)) throw error;
      skippedSet.add(chunk.file + " (invalid model output; may be partial)");
      continue;
    }
    if (!result) {
      skippedSet.add(chunk.file + " (token limit; may be partial)");
      continue;
    }
    reviewed.push(chunk);
    for (const f of result) {
      const row = acceptable(chunk, f, settings);
      if (
        row &&
        !prior.has(row.fingerprint) &&
        (unique.get(row.fingerprint)?.confidence ?? 0) < row.confidence
      )
        unique.set(row.fingerprint, row);
    }
  }
  if (lowMonthly && !reviewed.length) return budgetNotice();
  const items = [...unique.values()]
    .sort(
      (a, b) =>
        severities.indexOf(b.severity) - severities.indexOf(a.severity) ||
        b.confidence - a.confidence,
    )
    .slice(0, settings.maxComments);
  const reviewedChunks = reviewed.length;
  const s = reviewedChunks
    ? await summary(
        llm,
        {
          title: pr.title,
          findings: items,
          diffDigest: diffDigest(reviewed),
          sourceHash: digest(reviewed.map((c) => [c.file, c.rendered])),
          skipped: skippedSet.size,
        },
        budget,
        signal,
      )
    : undefined;
  const skippedList = [...skippedSet];
  const body =
    "## ReviewPilot\n\n" +
    (s
      ? clean(s.changed) +
        "\n\nRisk: **" +
        s.risk +
        "**.\n\n" +
        s.concerns.map((x) => "- " + clean(x)).join("\n")
      : reviewedChunks
        ? "Automated review of the available changed lines."
        : "No changed lines were reviewed with the configured filters and limits.") +
    "\n\n" +
    items.length +
    " new actionable " +
    (items.length === 1 ? "finding" : "findings") +
    "." +
    (skippedList.length
      ? "\n\nSkipped " +
        skippedList.length +
        " file(s) or portions:\n" +
        skippedList
          .slice(0, 20)
          .map((x) => "- " + clean(x))
          .join("\n")
      : "") +
    configNotice;
  const stats = {
    summary: body,
    input: budget.input,
    output: budget.output,
    cost:
      (budget.input * limits.inputRate + budget.output * limits.outputRate) /
      1e6,
  };
  if (dryRun) {
    const reason = await stopReason();
    if (reason) {
      await skip(reason);
      return;
    }
    const findingsBySeverity = {
      info: 0,
      low: 0,
      medium: 0,
      high: 0,
      critical: 0,
    };
    for (const item of items) findingsBySeverity[item.severity]++;
    dryRun({
      status: "completed",
      findingsBySeverity,
      findingCount: items.length,
      tokensIn: stats.input,
      tokensOut: stats.output,
      estimatedCost: stats.cost,
      reviewedChunks,
      skippedFilesOrPortions: skippedList.length,
    });
    return;
  }
  await db.stage(id, stats, items);
  await publish(stats, items);
}
export class InvalidRepoConfig extends Error {}
