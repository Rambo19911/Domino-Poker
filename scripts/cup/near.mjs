// Brings the start of the Weekly Cup near, in the Docker test environment only:
// the cup that is open for registration gets a start a few seconds away, so the
// rest of its life (check-in, the start, a cancelled or a running cup) can be
// seen without waiting for Saturday.
//
// Runs INSIDE the `server` container, mounted at /cup/near.mjs:
//   npm run cup:near            the start is the first whole minute at least 20 s away
//   npm run cup:near -- 90      ... at least 90 s away
//
// It changes one row of the test database and nothing in the server: the server
// reads the cup's row on every turn of its wake loop, so it opens check-in and
// starts the cup at the new instant by itself, exactly as it would on Saturday.
// It refuses to run anywhere but in that environment (CUP_TEST_ENVIRONMENT=docker,
// which only `scripts/cup/stack.mjs near` sets), and it never touches a cup that
// has left registration.
//
// It can be run again and again, with no `cup:reset` between. A cup keeps its id
// when its start moves, so a cup that was brought near and is over has used up
// the id of its week; the server then creates the cup of the next week at once
// and opens it for registration, and that is the cup the next `cup:near` moves.
// Every such run therefore takes the id of one more week: the ids run ahead of
// the calendar until `npm run cup:reset`. While a cup is still being played or
// settled, no cup is open for registration, and this script says which cup it
// is waiting for instead of touching it.

import { createRequire } from "node:module";

const SERVER_DIST = "/app/apps/server/dist";
const DEFAULT_SECONDS = 20;
/** How long to wait for the server to open the next cup after the one before it was settled. */
const WAIT_FOR_OPEN_CUP_MS = 8_000;

if (process.env.CUP_TEST_ENVIRONMENT !== "docker") {
  console.error("near.mjs is for the Docker test environment: run it with `npm run cup:near`.");
  process.exit(2);
}

const seconds = process.argv[2] === undefined ? DEFAULT_SECONDS : Number(process.argv[2]);
if (!Number.isSafeInteger(seconds) || seconds < 5 || seconds > 24 * 60 * 60) {
  console.error("Usage: near.mjs [seconds]   (a whole number from 5 to 86400)");
  process.exit(2);
}

const config = await import(`${SERVER_DIST}/config.js`);
const { Client } = createRequire(`${SERVER_DIST}/index.js`)("pg");

/** What a clock in `timeZone` shows at `instant`, as the cup's row writes it: 2026-12-19T10:00. */
function wallClock(instant, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    })
      .formatToParts(new Date(instant))
      .map((part) => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

const client = new Client({ connectionString: config.loadServerConfig().databaseUrl });
await client.connect();
try {
  // A start is a whole minute on the wall clock, like every start the schedule gives.
  const startsAt = Math.ceil((Date.now() + seconds * 1000) / 60_000) * 60_000;
  const openCup = () => client.query(`SELECT id, tz FROM cups WHERE state = 'registration' ORDER BY starts_at LIMIT 1`);
  let open = await openCup();
  // A cup that was settled an instant ago: the server opens the next one on its next wake.
  for (const deadline = Date.now() + WAIT_FOR_OPEN_CUP_MS; open.rowCount !== 1 && Date.now() < deadline; open = await openCup()) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (open.rowCount !== 1) {
    const inPlay = await client.query(`SELECT id, state FROM cups WHERE state NOT IN ('paid', 'refunded') ORDER BY starts_at LIMIT 1`);
    console.error(
      inPlay.rowCount === 1
        ? `No cup is open for registration: ${inPlay.rows[0].id} is "${inPlay.rows[0].state}". ` +
            "The next cup opens when that one is paid or refunded; run cup:near again then, or start over: npm run cup:reset, then npm run cup:up."
        : "No cup is open for registration, and none is being played. Is the server up with CUP_MODE=on? npm run cup:up"
    );
    process.exit(1);
  }
  const { id, tz } = open.rows[0];
  const moved = await client.query(
    `UPDATE cups SET starts_at = $2, local_start = $3 WHERE id = $1 AND state = 'registration'`,
    [id, startsAt, wallClock(startsAt, tz)]
  );
  if (moved.rowCount !== 1) {
    console.error(`${id} left registration meanwhile; nothing was changed.`);
    process.exit(1);
  }
  // One line of JSON: `npm run cup:smoke` reads it.
  console.log(JSON.stringify({ cupId: id, startsAt }));
} finally {
  await client.end();
}
