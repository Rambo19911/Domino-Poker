import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Admin panel tests: the cup page's texts and panels, rendered to markup in node
// (react-dom/server). `@/` is the app's root, as `tsconfig.json` `paths` says for Next.
export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: fileURLToPath(new URL("./", import.meta.url)) }]
  },
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"]
  }
});
