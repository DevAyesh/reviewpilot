import { createHash, randomUUID } from "node:crypto";
import type { Findings, Summary } from "../../../packages/shared/src/types.js";
import type { z } from "zod";

export type CallKind = "findings" | "repair" | "summary";
type Result = z.infer<typeof Findings> | z.infer<typeof Summary>;
type Call = {
  id: string;
  reviewId: string;
  installationId: string;
  requestKey: string;
  kind: CallKind;
};
export type History = {
  used: number;
  results: Map<string, unknown>;
  invalid: Set<string>;
};
export interface CallStore {
  resume(reviewId: string, installationId: string): Promise<History>;
  reserve(call: Call, reservedTokens: number): Promise<void>;
  release(call: Call): Promise<void>;
  settle(
    call: Call,
    usage: { input: number; output: number; cost: number },
    result: Result | null,
  ): Promise<void>;
}

export function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export class Journal {
  constructor(
    private db: CallStore,
    private reviewId: string,
    private installationId: string,
    private rates: { inputRate: number; outputRate: number },
    private history: History,
    readonly scope: string,
    private onProgress?: () => void,
  ) {}

  saved(key: string) {
    return this.history.results.get(key);
  }
  invalid(key: string, kind: CallKind) {
    return this.history.invalid.has(kind + ":" + key);
  }
  async start(requestKey: string, kind: CallKind, tokens: number) {
    const call = {
      id: randomUUID(),
      reviewId: this.reviewId,
      installationId: this.installationId,
      requestKey,
      kind,
    };
    await this.db.reserve(call, tokens);
    return call;
  }
  async finish(
    call: Call,
    input: number,
    output: number,
    result: Result | null,
  ) {
    const cost =
      (input * this.rates.inputRate + output * this.rates.outputRate) / 1e6;
    await this.db.settle(call, { input, output, cost }, result);
    if (result) this.history.results.set(call.requestKey, result);
    else this.history.invalid.add(call.kind + ":" + call.requestKey);
    this.onProgress?.();
  }
  release(call: Call) {
    return this.db.release(call);
  }
}
