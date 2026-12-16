import type { LLMProvider } from "../apps/worker/src/llm.js";
import type { Finding } from "../packages/shared/src/types.js";

const rules: Array<{
  side?: Finding["side"];
  pattern: RegExp;
  category: Finding["category"];
}> = [
  { pattern: /Embed request-derived text directly/, category: "security" },
  { pattern: /Store the service credential in source/, category: "security" },
  { pattern: /Return private records without checking/, category: "security" },
  {
    pattern: /Run a backtracking regex with nested repetitions/,
    category: "security",
  },
  { pattern: /return row\.name;/, category: "bug" },
  { pattern: /i <= values\.length/, category: "bug" },
  { pattern: /void measure\(\)\.then\(render\)/, category: "error-handling" },
  { pattern: /separate database query for each row/, category: "performance" },
  { pattern: /return cents;$/, category: "bug" },
  { pattern: /expect\(kilometers\(1000\)\);/, category: "testing" },
  { side: "LEFT", pattern: /if \(whole === 0\) return 0;/, category: "bug" },
  { pattern: /const first = labels\[0\]!;/, category: "bug" },
];

// A fixture-specific transport/parser regression oracle, not a reviewer.
// Its patterns are independent of the expected-answers manifest.
export const mock: LLMProvider = {
  async complete(system, input, _maxOutput, signal) {
    signal.throwIfAborted();
    const { diff } = JSON.parse(input) as { diff: string };
    const findings: Finding[] = [];
    for (const row of diff.split("\n")) {
      const match = /^(\+|-)\t(\d*)\t(\d*)\t([^]*)$/.exec(row);
      if (!match) continue;
      const [, op, oldLine, newLine, source = ""] = match;
      const side = op === "+" ? "RIGHT" : "LEFT";
      for (const { category, pattern, side: ruleSide } of rules)
        if (side === (ruleSide ?? "RIGHT") && pattern.test(source))
          findings.push({
            line: Number(side === "RIGHT" ? newLine : oldLine),
            side,
            category,
            severity: "medium",
            confidence: 0.99,
            title: "Fixture regression finding",
            message: "Apply the relevant defensive repair for this example.",
            suggestion: null,
          });
    }
    const text = JSON.stringify({ findings });
    return {
      text,
      input: Math.ceil((system.length + input.length) / 4),
      output: Math.ceil(text.length / 4),
    };
  },
};
