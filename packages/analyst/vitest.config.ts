import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Catches a test that hangs, not a slow computer: see `apps/web/vitest.config.ts`.
    testTimeout: 30_000
  }
});
