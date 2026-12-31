import { defineConfig } from "vitest/config";

/** `npm run test:way-back` only: it needs Docker and a build of the live release. */
export default defineConfig({
  test: {
    include: ["test/wayback/turns.ts", "test/wayback/leagueWeeks.ts", "test/wayback/testDatabase.ts"],
    globalSetup: "test/wayback/releases.ts",
    reporters: ["verbose"],
    // Longer than a server may take before it counts as hanging: what is wrong is told by the look, not by the clock.
    testTimeout: 600_000,
    hookTimeout: 600_000,
    expect: { poll: { timeout: 60_000 } }
  }
});
