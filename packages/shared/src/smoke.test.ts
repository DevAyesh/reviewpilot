import { expect, it } from "vitest";
it("runs in the workspace", () =>
  expect(new URL("https://example.test").hostname).toBe("example.test"));
