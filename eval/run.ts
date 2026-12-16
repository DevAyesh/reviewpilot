import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { Finding, Settings } from "../packages/shared/src/types.js";
import { prepare } from "../apps/worker/src/diff.js";
import {
  findings,
  OpenAILLMProvider,
  reviewInput,
  TokenBudget,
  type LLMProvider,
} from "../apps/worker/src/llm.js";
import { acceptable, type Positioned } from "../apps/worker/src/review.js";
import { mock } from "./mock.js";

const PromptVersion = "review-v1"; // findings() invokes the production V1 prompt.
const SettingsForEval = Settings.parse({});
const Expected = Finding.pick({ line: true, side: true, category: true });
const Case = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{1,55}$/),
    file: z
      .string()
      .regex(/^src\/[a-zA-Z0-9._/-]+\.ts$/)
      .max(128),
    expected: z.array(Expected).max(20),
  })
  .strict();
const Cases = z.array(Case).min(15).max(50);
type Case = z.infer<typeof Case>;
type Location = z.infer<typeof Expected> & { file: string };
const key = ({ file, line, side, category }: Location) =>
  JSON.stringify([file, line, side, category]);

function compare(expected: Location[], actual: Location[]) {
  const remaining = new Set(expected.map(key));
  let tp = 0;
  const unexpected: Location[] = [];
  for (const row of actual) {
    if (remaining.delete(key(row))) tp++;
    else {
      const { file, line, side, category } = row;
      unexpected.push({ file, line, side, category });
    }
  }
  return {
    tp,
    fp: unexpected.length,
    fn: remaining.size,
    unexpected,
    missed: expected.filter((row) => remaining.has(key(row))),
  };
}

async function load() {
  const raw = await readFile(new URL("./cases.json", import.meta.url), "utf8");
  const cases = Cases.parse(JSON.parse(raw));
  if (new Set(cases.map(({ id }) => id)).size !== cases.length)
    throw new Error("Eval fixture IDs must be unique.");
  return Promise.all(
    cases.map(async ({ id, file, expected }: Case) => {
      const patch = await readFile(
        new URL(`./fixtures/${id}.diff`, import.meta.url),
        "utf8",
      );
      const { chunks, skipped } = prepare(
        [{ path: file, patch, status: "modified" }],
        {
          maxFiles: 1,
          maxLines: 50,
          maxTokens: 8_000,
          ignore: [],
        },
      );
      if (!chunks.length || skipped.length)
        throw new Error("A fixture has no reviewable chunks.");
      const anchors = expected.map((row) => ({ ...row, file }));
      if (
        new Set(anchors.map(key)).size !== anchors.length ||
        anchors.some(
          (row) =>
            !chunks.some((chunk) =>
              chunk.lines.some((line) =>
                row.side === "RIGHT"
                  ? line.kind === "add" && line.next === row.line
                  : line.kind === "delete" && line.old === row.line,
              ),
            ),
        )
      )
        throw new Error(
          "An expected finding must target a unique changed line and category.",
        );
      return { id, anchors, chunks };
    }),
  );
}

async function run(llm: LLMProvider, provider: string) {
  const cases = await load();
  let tp = 0,
    fp = 0,
    fn = 0,
    errors = 0,
    rejected = 0;
  const results = [];
  for (const { id, anchors, chunks } of cases) {
    const budget = new TokenBudget(24_000);
    const accepted = new Map<string, Positioned>();
    let error = false;
    for (const chunk of chunks) {
      try {
        const rows = await findings(
          llm,
          reviewInput(
            chunk,
            {
              title: "Update code behavior",
              body: "",
            },
            SettingsForEval,
          ),
          budget,
          AbortSignal.timeout(55_000),
        );
        if (!rows) throw new Error("Evaluation token budget exceeded.");
        for (const row of rows) {
          const clean = acceptable(chunk, row, SettingsForEval);
          if (clean) accepted.set(clean.fingerprint, clean);
          else rejected++;
        }
      } catch {
        // Never print provider response content, transport headers, or errors.
        error = true;
        errors++;
        break;
      }
    }
    const result = compare(anchors, [...accepted.values()]);
    tp += result.tp;
    fp += result.fp;
    fn += result.fn;
    results.push({
      id,
      ...(error && { error: "Review incomplete" }),
      ...result,
    });
  }
  const precision = tp + fp === 0 ? null : tp / (tp + fp);
  const recall = tp + fn === 0 ? null : tp / (tp + fn);
  console.log(
    JSON.stringify(
      {
        provider,
        promptVersion: PromptVersion,
        source:
          provider === "mock"
            ? "fixture oracle; not inference"
            : "live model inference",
        caseCount: cases.length,
        precision,
        recall,
        truePositives: tp,
        falsePositives: fp,
        falseNegatives: fn,
        rejectedByProductionFilters: rejected,
        casesWithProviderErrors: errors,
        results,
      },
      null,
      2,
    ),
  );
  if (errors || (provider === "mock" && (fp || fn))) process.exitCode = 1;
}

async function main() {
  const { values } = parseArgs({
    options: { provider: { type: "string", default: "mock" } },
  });
  if (values.provider === "mock") return run(mock, values.provider);
  if (values.provider !== "openai") {
    console.error("Usage: pnpm eval --provider mock|openai");
    process.exitCode = 2;
    return;
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    console.error("OpenAI eval not run: OPENAI_API_KEY is not set.");
    process.exitCode = 2;
    return;
  }
  return run(
    new OpenAILLMProvider(
      apiKey,
      process.env.OPENAI_MODEL?.trim() || "gpt-4.1-mini",
    ),
    values.provider,
  );
}

main().catch(() => {
  console.error(
    "Eval could not run. Check the arguments and checked-in fixture data.",
  );
  process.exitCode = 2;
});
