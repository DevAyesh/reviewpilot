import { afterEach, expect, it, vi } from "vitest";
import OpenAI from "openai";
import { OpenAILLMProvider } from "./llm.js";

vi.mock("openai", () => ({
  default: vi.fn(function MockOpenAI() {}),
}));

afterEach(() => vi.unstubAllEnvs());

it("disables model SDK logging even when verbose logging is requested in the environment", () => {
  vi.stubEnv("OPENAI_LOG", "debug");
  new OpenAILLMProvider("local model fixture only", "fixture-model");
  expect(OpenAI).toHaveBeenCalledWith(
    expect.objectContaining({ logLevel: "off" }),
  );
});
