// npm run test:postgres:docker - the server's PostgreSQL tests against a throwaway database.
import { spawnSync } from "node:child_process";
import process from "node:process";

import { withDatabases } from "./test-database.mjs";

process.exitCode = await withDatabases(["domino_test"], (address) => {
  const env = { ...process.env, TEST_POSTGRES_DATABASE_URL: address("domino_test") };
  return spawnSync("npm run test:postgres --workspace apps/server", { stdio: "inherit", shell: true, env }).status ?? 1;
});
