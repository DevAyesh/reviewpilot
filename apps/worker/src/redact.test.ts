import { it, expect } from "vitest";
import { Settings } from "../../../packages/shared/src/types.js";
import { chunksFor, parsePatch } from "./diff.js";
import { reviewInput, diffDigest } from "./llm.js";
import { redact } from "./redact.js";

it("masks credentials in metadata, code and digest before clipping", () => {
  const values = [
    "postgresql://user:pw@db:555/name",
    "redis://:pw@cache",
    "mongodb+srv://user:pw@db/a",
    "eyJabc.def.ghi",
    "Bearer sensitive-value",
    "ghp_" + "z".repeat(27),
    "sk-ant-" + "b".repeat(24),
    "xoxb-" + "c".repeat(22),
    "AIza" + "a".repeat(35),
  ];
  const body = values.join(" ");
  const chunks = chunksFor(
    { path: "x.ts", status: "added" },
    parsePatch("@@ -0,0 +1 @@\n+" + body),
  );
  for (const text of [
    redact(body),
    reviewInput(
      chunks[0]!,
      { title: body, body },
      Settings.parse({ rules: body }),
    ),
    diffDigest(chunks),
  ]) {
    for (const value of values) expect(text).not.toContain(value);
    expect(text).toContain("[redacted]");
  }
});
it.each(["+", "-"])(
  "masks a PEM block across three chunks without moving %s anchors",
  (mark) => {
    const lines = [
      "-----BEGIN RSA PRIVATE KEY-----",
      ...Array(102).fill("confidential-material"),
      "-----END RSA PRIVATE KEY-----",
      "safe();",
    ];
    const header = mark === "+" ? "@@ -0,0 +1,105 @@" : "@@ -1,105 +0,0 @@";
    const chunks = chunksFor(
      { path: "key.ts", status: "modified" },
      parsePatch([header, ...lines.map((s) => mark + s)].join("\n")),
    );
    expect(chunks).toHaveLength(3);
    for (const chunk of chunks) {
      expect(chunk.rendered).not.toContain("confidential-material");
      expect(chunk.rendered).toContain("[redacted]");
    }
    expect(chunks.at(-1)!.lines.at(-1)).toMatchObject({
      text: "safe();",
      [mark === "+" ? "next" : "old"]: 105,
    });
    expect(diffDigest(chunks)).not.toContain("confidential-material");
  },
);
