import { expect, it } from "vitest";
import { decodeRepoConfig } from "./github.js";
import { mergeSettings } from "../../../packages/shared/src/types.js";
it("applies YAML only to explicitly provided values", () => {
  expect(
    mergeSettings(
      { maxComments: 4, language: "French" },
      decodeRepoConfig('ignore:\n  - "docs/**"\nmaxComments: 2'),
    ),
  ).toMatchObject({ ignore: ["docs/**"], maxComments: 2, language: "French" });
});
it("rejects duplicate keys, unsafe expansion and invalid values", () => {
  expect(() => decodeRepoConfig("maxComments: 1\nmaxComments: 2")).toThrow();
  expect(() => decodeRepoConfig("a: &value [1, 2]\nb: *value")).toThrow();
  expect(() =>
    mergeSettings({}, decodeRepoConfig("maxComments: 100")),
  ).toThrow();
});
