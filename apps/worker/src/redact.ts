import type { Line } from "./diff.js";
const pemStart = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i;
const pemEnd = /-----END [A-Z0-9 ]*PRIVATE KEY-----/i;
const mask = "[redacted]";
export function redact(text: string) {
  return text
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi,
      mask,
    )
    .replace(
      /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|sqlserver|mssql|cockroachdb|amqps?):\/\/[^\s"'<>]+/gi,
      mask,
    )
    .replace(/\bbearer[ \t]+[a-z0-9._~+/=-]+/gi, mask)
    .replace(/\beyJ[\w-]*\.[\w-]+\.[\w-]*/g, mask)
    .replace(
      /\b(?:gh[pousr]_[\w-]{20,}|github_pat_[\w-]{20,}|sk-[\w-]{16,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{30,}|xox[baprs]-[\w-]{10,}|(?:sk|rk)_(?:live|test)_[\w-]{12,}|glpat-[\w-]{12,}|npm_[\w-]{20,}|SG\.[\w-]{12,}\.[\w-]{12,})/gi,
      mask,
    );
}

// Track original and replacement independently, including across hunk boundaries.
export function redactHunks(hunks: Line[][]) {
  const masked = new Set<Line>();
  for (const side of ["old", "next"] as const) {
    let inside = false;
    for (const hunk of hunks)
      for (const line of hunk) {
        if (line[side] === null) continue;
        if (pemStart.test(line.text)) inside = true;
        if (inside || pemEnd.test(line.text)) masked.add(line);
        if (pemEnd.test(line.text)) inside = false;
      }
  }
  return hunks.map((hunk) =>
    hunk.map((line) => (masked.has(line) ? { ...line, text: mask } : line)),
  );
}
