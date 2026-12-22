import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The tests check the updater's files against the shared schemas, from source and not from dist.
export default defineConfig({
  resolve: {
    alias: {
      "@domino-poker/shared": fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url))
    }
  }
});
