// Makes a running Weekly Cup short, in the Docker test environment only: every
// stage of the running cup that is not drawn yet will play the given number of
// rounds, so a whole cup can be watched to its payout in minutes instead of an
// evening.
//
// Runs INSIDE the `server` container, mounted at /cup/short.mjs:
//   npm run cup:short           every stage that is not drawn yet plays 1 round
//   npm run cup:short -- 3      ... plays 3 rounds
//
// A cup's stages are written when it starts, and the stage it starts with is
// drawn in the same instant: so this is run after the start, and the first stage
// plays its full length. It changes the `rounds` of rows of the test database
// and nothing in the server: the server reads a stage's row when it draws the
// stage and opens its tables. A stage that is drawn or over is never touched.
// It refuses to run anywhere but in that environment (CUP_TEST_ENVIRONMENT=docker,
// which only `scripts/cup/stack.mjs short` sets).

import { createRequire } from "node:module";

const SERVER_DIST = "/app/apps/server/dist";
const DEFAULT_ROUNDS = 1;
/** The longest stage a cup has by its own rules. */
const MAX_ROUNDS = 40;

if (process.env.CUP_TEST_ENVIRONMENT !== "docker") {
  console.error("short.mjs is for the Docker test environment: run it with `npm run cup:short`.");
  process.exit(2);
}

const rounds = process.argv[2] === undefined ? DEFAULT_ROUNDS : Number(process.argv[2]);
if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > MAX_ROUNDS) {
  console.error(`Usage: short.mjs [rounds]   (a whole number from 1 to ${MAX_ROUNDS})`);
  process.exit(2);
}

const config = await import(`${SERVER_DIST}/config.js`);
const { Client } = createRequire(`${SERVER_DIST}/index.js`)("pg");

const client = new Client({ connectionString: config.loadServerConfig().databaseUrl });
await client.connect();
try {
  const running = await client.query(`SELECT id FROM cups WHERE state = 'running' ORDER BY starts_at LIMIT 1`);
  if (running.rowCount !== 1) {
    console.error("No cup is running. A cup's stages exist from its start on: bring a cup to its start first (npm run cup:near).");
    process.exit(1);
  }
  const cupId = running.rows[0].id;
  const made = await client.query(
    `UPDATE cup_stages SET rounds = $2 WHERE cup_id = $1 AND state = 'pending' RETURNING idx, rule`,
    [cupId, rounds]
  );
  const stages = made.rows.sort((a, b) => a.idx - b.idx).map((row) => ({ stage: row.idx, rule: row.rule }));
  console.log(
    stages.length === 0
      ? `${cupId}: every stage is drawn already; nothing was changed.`
      : `${cupId}: ${stages.map((row) => `stage ${row.stage} (${row.rule})`).join(", ")} will play ${rounds} round(s).`
  );
  // One line of JSON: `npm run cup:smoke -- --cup` reads it.
  console.log(JSON.stringify({ cupId, rounds, stages }));
} finally {
  await client.end();
}
