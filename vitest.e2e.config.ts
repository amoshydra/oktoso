import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/e2e/**/*.e2e.ts"],
    testTimeout: 60_000,
    retry: 1,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
