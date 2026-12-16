import { describe, expect, it } from "vitest";
import { parseTheme, resolveTheme } from "./theme-preference";

describe("ReviewPilot theme preference", () => {
  it("uses a saved choice even when the system preference differs", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("follows the system when storage is empty or invalid", () => {
    expect(resolveTheme(null, true)).toBe("dark");
    expect(resolveTheme("automatic", false)).toBe("light");
    expect(parseTheme("DARK")).toBeNull();
  });
});
