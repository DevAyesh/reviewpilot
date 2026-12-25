import { vi } from "vitest";
import type { CallStore } from "../apps/worker/src/checkpoints.js";

export function memoryCalls() {
  const results = new Map<string, unknown>();
  const invalid = new Set<string>();
  const pending = new Map<string, number>();
  let spent = 0;
  return {
    resume: vi.fn<CallStore["resume"]>(async () => ({
      used: spent + [...pending.values()].reduce((a, b) => a + b, 0),
      results: new Map(results),
      invalid: new Set(invalid),
    })),
    reserve: vi.fn<CallStore["reserve"]>(async (call, tokens) => {
      pending.set(call.id, tokens);
    }),
    release: vi.fn<CallStore["release"]>(async (call) => {
      pending.delete(call.id);
    }),
    settle: vi.fn<CallStore["settle"]>(async (call, usage, result) => {
      if (!pending.delete(call.id)) return;
      spent += usage.input + usage.output;
      if (result) results.set(call.requestKey, result);
      else invalid.add(call.kind + ":" + call.requestKey);
    }),
  };
}
