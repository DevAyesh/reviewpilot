import { expect, it } from "vitest";
import { collectChangedFiles } from "./github.js";
const page = (number: number, count: number) => ({
  data: Array.from({ length: count }, (_, index) => ({
    filename: "src/" + number + "-" + index + ".ts",
    status: "modified",
    changes: 2,
  })),
});
async function* exactlyThreeHundred() {
  yield page(1, 100);
  yield page(2, 100);
  yield page(3, 100);
}
it("does not report omitted files when the last real file is exactly the fetch limit", async () => {
  const found = await collectChangedFiles(exactlyThreeHundred());
  expect(found).toHaveLength(300);
  expect(found.at(-1)?.path).toBe("src/3-99.ts");
});
it("only appends a fetch-limit notice after observing a file over the cap", async () => {
  async function* more() {
    yield* exactlyThreeHundred();
    yield page(4, 20);
  }
  const found = await collectChangedFiles(more());
  expect(found).toHaveLength(301);
  expect(found.at(-1)?.status).toBe("skipped");
});
