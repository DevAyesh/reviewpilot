import { describe, expect, it } from "vitest";
import files from "../../../fixtures/changed-files.json" with { type: "json" };
import { chunksFor, estimate, ignored, parsePatch, prepare } from "./diff.js";
describe("token estimates", () => {
  // Reference counts for literal text in o200k_base and cl100k_base.
  it.each([
    ["你好，世界！日本語で説明してください。مرحبا بالعالم", 14, 28],
    ["(()=>{for(let i=0;i<1e4;++i)a[i]=b[i]^0xff})();".repeat(10), 230, 230],
    ["<|endoftext|>", 7, 7],
  ] as const)("counts literal input case %#", (input, modern, legacy) => {
    expect(estimate(input)).toBe(Math.max(modern, legacy));
    expect(estimate(input)).toBeLessThan(Buffer.byteLength(input));
  });
});
describe("unified diff", () => {
  it("maps both sides with independent numbers", () => {
    expect(parsePatch(files[0]?.patch ?? "")[0]).toMatchObject([
      { old: 7, next: 7 },
      { old: 8, next: null },
      { old: null, next: 8 },
      { old: 9, next: 9 },
    ]);
    expect(parsePatch(files[2]?.patch ?? "")[0]).toMatchObject([
      { old: 1, next: null },
      { old: 2, next: null },
    ]);
  });
  it("skips truncated patches and excludes ignored files", () => {
    expect(parsePatch("@@ -1,2 +1,2 @@\n-a\n+b")).toEqual([]);
    expect(ignored("vendor/mod.ts", [])).toBe(true);
    expect(ignored("x/test.ts", ["**/test.ts"])).toBe(true);
    expect(ignored("src/main.ts", [])).toBe(false);
  });
  it("handles renames, binary and large files and token caps", () => {
    const r = prepare(files, {
      maxFiles: 4,
      maxLines: 20,
      maxTokens: 4000,
      ignore: [],
    });
    expect(r.chunks).toHaveLength(3);
    expect(r.skipped).toHaveLength(3);
    expect(
      r.chunks.find((c) => c.file === "src/renamed.ts")?.lines.at(-1)?.next,
    ).toBe(2);
    expect(
      prepare(files, { maxFiles: 1, maxLines: 20, maxTokens: 10, ignore: [] })
        .chunks,
    ).toEqual([]);
  });
  it("adds bounded context between windows", () => {
    const r = chunksFor(
      { path: "a.ts", status: "modified" },
      [
        Array.from({ length: 10 }, (_, i) => ({
          kind: "add",
          old: null,
          next: i + 1,
          text: "changed",
        })),
      ],
      4,
    );
    expect(r).toHaveLength(3);
    expect(r[1]?.lines[0]?.next).toBe(2);
  });
});
it("drops pathological patches, missing text, and disallowed files before model input", () => {
  expect(parsePatch("x".repeat(256_001))).toEqual([]);
  expect(parsePatch("@@ -1 +1 @@\nnot-a-unified-line")).toEqual([]);
  expect(parsePatch("@@ -1 +1 @@\n+a\n+b")).toEqual([]);
  const result = prepare(
    [
      { path: "extensionless", status: "binary" },
      { path: "truncated.ts", status: "modified", patch: "@@ -1 +1 @@" },
    ],
    { maxFiles: 4, maxTokens: 4000, maxLines: 20, ignore: [] },
  );
  expect(result.skipped).toEqual([
    "extensionless (no text patch)",
    "truncated.ts (incomplete patch)",
  ]);
});
