import { minimatch } from "minimatch";
import { redactHunks } from "./redact.js";
import { countTokens as cl100k } from "gpt-tokenizer/encoding/cl100k_base";
import { countTokens as o200k } from "gpt-tokenizer/encoding/o200k_base";
export type ChangedFile = {
  path: string;
  status: string;
  patch?: string;
  changes?: number;
  skipReason?: string;
};
export type Line = {
  kind: "context" | "add" | "delete";
  old: number | null;
  next: number | null;
  text: string;
};
export type Chunk = {
  file: string;
  language: string;
  lines: Line[];
  hunk: readonly Line[];
  rendered: string;
  tokens: number;
};
const extensions: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript",
  js: "JavaScript",
  py: "Python",
  php: "PHP",
  sql: "SQL",
  go: "Go",
  rs: "Rust",
};
export function ignored(path: string, globs: string[]) {
  return (
    /(^|\/)(vendor|node_modules|dist|build|coverage|generated|third_party)\//i.test(
      path,
    ) ||
    /(^|\/)([^/]*\.lock|package-lock\.json|pnpm-lock\.yaml|go\.sum)$/i.test(
      path,
    ) ||
    /\.(min\.(js|css)|map|png|jpe?g|gif|svg|webp|ico|pdf|zip|gz|woff2?|mp4|mp3|exe|bin|wasm)$/i.test(
      path,
    ) ||
    globs.some((g) =>
      minimatch(path, g, {
        dot: true,
        nocomment: true,
        nonegate: true,
        nobrace: true,
        noext: true,
      }),
    )
  );
}
export function parsePatch(patch: string): Line[][] {
  if (Buffer.byteLength(patch) > 256000) return [];
  const hunks: Line[][] = [];
  let current: Line[] | undefined,
    left = 0,
    right = 0,
    old = 0,
    next = 0;
  for (const raw of patch.split("\n")) {
    const line = raw.replace(/\r$/, "");
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (h) {
      if (current && (old || next)) return [];
      left = Number(h[1]);
      right = Number(h[3]);
      old = Number(h[2] ?? 1);
      next = Number(h[4] ?? 1);
      if (![left, right, old, next].every(Number.isSafeInteger)) return [];
      current = [];
      hunks.push(current);
      continue;
    }
    if (!current || line === "\\ No newline at end of file" || line === "")
      continue;
    if (line[0] === "+") {
      current.push({
        kind: "add",
        old: null,
        next: right++,
        text: line.slice(1),
      });
      next--;
    } else if (line[0] === "-") {
      current.push({
        kind: "delete",
        old: left++,
        next: null,
        text: line.slice(1),
      });
      old--;
    } else if (line[0] === " ") {
      current.push({
        kind: "context",
        old: left++,
        next: right++,
        text: line.slice(1),
      });
      old--;
      next--;
    } else return [];
    if (old < 0 || next < 0) return [];
  }
  return old || next ? [] : hunks;
}
// Treat special-token spellings in untrusted code as literal text.
const literal = { disallowedSpecial: new Set<string>() };
export const estimate = (s: string) =>
  Math.max(o200k(s, literal), cl100k(s, literal));
export function chunksFor(file: ChangedFile, hunks: Line[][], size = 48) {
  const chunks: Chunk[] = [];
  for (const h of redactHunks(hunks))
    for (let i = 0; i < h.length; i += size) {
      if (!h.slice(i, i + size).some((l) => l.kind !== "context")) continue;
      const lines = h.slice(Math.max(0, i - 3), i + size + 3);
      const rendered = lines
        .map((l) =>
          [
            l.kind === "context" ? " " : l.kind === "add" ? "+" : "-",
            l.old ?? "",
            l.next ?? "",
            l.text,
          ].join("\t"),
        )
        .join("\n");
      chunks.push({
        file: file.path,
        language:
          extensions[file.path.split(".").pop()?.toLowerCase() ?? ""] ?? "text",
        lines,
        hunk: h,
        rendered,
        tokens: estimate(rendered) + estimate(file.path),
      });
    }
  return chunks;
}
const risk = (path: string) =>
  /auth|session|payment|permission|migration|\.sql/i.test(path)
    ? 3
    : /\.test\.|tests?\/|\.md$/i.test(path)
      ? 0
      : 1;
export function prepare(
  files: ChangedFile[],
  limits: {
    maxFiles: number;
    maxLines: number;
    maxTokens: number;
    ignore: string[];
  },
) {
  const chunks: Chunk[] = [];
  const skipped: string[] = [];
  let used = 0,
    count = 0;
  for (const f of [...files].sort(
    (a, b) => risk(b.path) - risk(a.path) || a.path.localeCompare(b.path),
  )) {
    if (f.skipReason) {
      skipped.push(f.path + " (" + f.skipReason + ")");
      continue;
    }
    if (ignored(f.path, limits.ignore)) {
      skipped.push(f.path + " (ignored)");
      continue;
    }
    if (!f.patch) {
      skipped.push(f.path + " (no text patch)");
      continue;
    }
    const hunks = parsePatch(f.patch);
    if (!hunks.length) {
      skipped.push(f.path + " (incomplete patch)");
      continue;
    }
    if (
      count >= limits.maxFiles ||
      hunks.reduce((n, h) => n + h.length, 0) > limits.maxLines ||
      (f.changes ?? 0) > limits.maxLines
    ) {
      skipped.push(f.path + " (file or line limit)");
      continue;
    }
    const next = chunksFor(f, hunks);
    const tokens = next.reduce((n, c) => n + c.tokens, 0);
    if (used + tokens > limits.maxTokens) {
      skipped.push(f.path + " (token limit)");
      continue;
    }
    chunks.push(...next);
    used += tokens;
    count++;
  }
  return { chunks, skipped };
}
