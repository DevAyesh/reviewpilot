import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Settings, type Finding } from "../../../packages/shared/src/types.js";
import { chunksFor, parsePatch, prepare } from "./diff.js";
import { acceptable, inlineBody } from "./review.js";

const patch = (name: string) =>
  readFileSync(
    new URL(`../../../fixtures/live-diffs/${name}.patch`, import.meta.url),
    "utf8",
  );

const settings = Settings.parse({});
const finding: Finding = {
  line: 9,
  side: "RIGHT",
  category: "bug",
  severity: "medium",
  confidence: 0.9,
  title: "Check the unit",
  message: "Ensure the total uses the expected unit.",
  suggestion: "  const result = cents / 100;",
};

describe("GitHub-style changed-file patches", () => {
  it("maps a rename with multiple hunks independently on each side", () => {
    const input = patch("renamed");
    const hunks = parsePatch(input);
    expect(
      hunks.map((hunk) => hunk.map(({ kind, old, next }) => [kind, old, next])),
    ).toEqual([
      [
        ["context", 8, 8],
        ["delete", 9, null],
        ["add", null, 9],
        ["add", null, 10],
        ["context", 10, 11],
        ["context", 11, 12],
      ],
      [
        ["context", 26, 27],
        ["delete", 27, null],
        ["delete", 28, null],
        ["add", null, 28],
        ["context", 29, 29],
      ],
      [["add", null, 61]],
    ]);
    const result = prepare(
      [{ path: "src/total.ts", status: "renamed", patch: input }],
      { maxFiles: 3, maxLines: 50, maxTokens: 10_000, ignore: [] },
    );
    expect(result.chunks.map(({ file }) => file)).toEqual([
      "src/total.ts",
      "src/total.ts",
      "src/total.ts",
    ]);
    expect(result.skipped).toEqual([]);
  });

  it("keeps deleted-file comments on the LEFT and never formats a suggestion", () => {
    const file = { path: "src/legacy.ts", status: "removed" };
    const chunk = chunksFor(file, parsePatch(patch("deleted")))[0]!;
    expect(chunk.lines.map(({ old, next }) => [old, next])).toEqual([
      [1, null],
      [2, null],
      [3, null],
    ]);
    expect(
      acceptable(chunk, { ...finding, line: 2 }, settings),
    ).toBeUndefined();
    const removed = acceptable(
      chunk,
      { ...finding, line: 2, side: "LEFT" },
      settings,
    )!;
    expect(removed).toMatchObject({
      file: file.path,
      line: 2,
      side: "LEFT",
      suggestion: null,
    });
    expect(inlineBody(removed)).not.toContain("```suggestion");
  });

  it("only attaches suggestions to exact changed RIGHT lines in the current hunk", () => {
    const [first, second] = chunksFor(
      { path: "src/total.ts", status: "renamed" },
      parsePatch(patch("renamed")),
    );
    expect(
      acceptable(first!, { ...finding, line: 8 }, settings),
    ).toBeUndefined();
    expect(
      acceptable(first!, { ...finding, line: 28 }, settings),
    ).toBeUndefined();
    expect(
      acceptable(second!, { ...finding, line: 27 }, settings),
    ).toBeUndefined();
    expect(
      acceptable(second!, { ...finding, line: 28, side: "LEFT" }, settings)
        ?.suggestion,
    ).toBeNull();
    const added = acceptable(first!, finding, settings)!;
    const safe = acceptable(
      first!,
      { ...finding, suggestion: "\u061cif (a < b \u202e&& b > c)\u2069" },
      settings,
    )!;
    expect(safe.suggestion).toBe("if (a < b && b > c)");
    expect(inlineBody(safe)).toContain("if (a < b && b > c)");
    expect(
      acceptable(
        first!,
        { ...finding, suggestion: "\x60\u200f\x60\x60" },
        settings,
      )?.suggestion,
    ).toBeNull();
    expect(inlineBody(added)).toContain(
      "```suggestion\n  const result = cents / 100;\n```",
    );
    expect(
      acceptable(
        first!,
        { ...finding, suggestion: "replace\nnext line" },
        settings,
      )?.suggestion,
    ).toBeNull();
  });

  it("preserves Unicode, strips CRLF terminators and does not count missing-newline markers", () => {
    expect(parsePatch(patch("unicode"))[0]?.[1]).toEqual({
      kind: "add",
      old: null,
      next: 10,
      text: 'export const greeting = "ආයුබෝවන්, café ☕";',
    });
    expect(patch("crlf")).toContain("\r\n");
    expect(parsePatch(patch("crlf"))[0]?.map(({ text }) => text)).toEqual([
      "export const discounts = [",
      "  10,",
      "  15,",
      "];",
    ]);
    expect(patch("no-final-newline").endsWith("\n")).toBe(false);
    expect(
      parsePatch(patch("no-final-newline"))[0]?.map(({ old, next }) => [
        old,
        next,
      ]),
    ).toEqual([
      [1, null],
      [null, 1],
    ]);
  });

  it("skips a binary patch and line-limited huge hunk; maps all lines when allowed", () => {
    const huge = {
      path: "src/generated-values.ts",
      status: "modified",
      changes: 242,
      patch: patch("huge-hunk"),
    };
    const binary = { path: "assets/fixture", status: "modified", changes: 0 };
    const limits = {
      maxFiles: 5,
      maxLines: 250,
      maxTokens: 90_000,
      ignore: [],
    };
    const capped = prepare([huge, binary], { ...limits, maxLines: 100 });
    expect(capped.chunks).toEqual([]);
    expect(capped.skipped).toEqual(
      expect.arrayContaining([
        "assets/fixture (no text patch)",
        "src/generated-values.ts (file or line limit)",
      ]),
    );
    const { chunks } = prepare([huge], limits);
    expect(chunks).toHaveLength(6);
    const mapped = new Set(
      chunks.flatMap(({ lines }) => lines.map(({ next }) => next)),
    );
    expect([...mapped]).toEqual(Array.from({ length: 242 }, (_, i) => i + 2));
    expect(Math.max(...chunks.map(({ lines }) => lines.length))).toBe(54);
  });
});
