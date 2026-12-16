import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["apps/**/*.test.ts", "packages/**/*.test.ts"],
    coverage: {
      include: ["apps/worker/src/**/*.ts", "packages/shared/src/**/*.ts"],
      reporter: ["text", "html"],
    },
  },
});
