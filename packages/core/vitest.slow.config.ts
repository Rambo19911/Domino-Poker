import { defineConfig } from "vitest/config";

/** Slow, on-demand statistical samples only (`*.slow.test.ts`). See vitest.config.ts. */
export default defineConfig({
  test: {
    include: ["**/*.slow.test.ts"],
    testTimeout: 600_000,
    hookTimeout: 600_000
  }
});
