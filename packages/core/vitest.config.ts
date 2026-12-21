import { configDefaults, defineConfig } from "vitest/config";

/**
 * The slot RTP audit enumerates the full 128^5 line space and runs 1M seeded
 * spins, so it is far too slow for the default suite. It is excluded here and
 * runs on demand via `npm run test:math` (vitest.math.config.ts).
 *
 * `*.slow.test.ts` (the Classic hard-bot strength sample, ~40 s) is excluded
 * the same way and runs on demand via `npm run test:slow` (vitest.slow.config.ts).
 */
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "**/*.math.test.ts", "**/*.slow.test.ts"]
  }
});
