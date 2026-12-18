// npm run cup:smoke - proves the Docker test environment from the host, through
// Caddy only: the same doors a browser uses. TLS is verified against Caddy's own
// root certificate, so a wrong or missing certificate fails the check.
//
// It also proves the Weekly Cup's money through the same doors: a seeded account
// registers, the balance drops by exactly the entry fee, and so on (see below).
//
// The full run also proves the conductor and the refund: it brings the start of
// the cup near, checks three of the six seeded accounts in, and waits for the
// server to cancel the cup at its start by itself, since fewer than nine came,
// and to return every fee. It then sees the cup's seed revealed, and the next
// cup open for registration.
//
// The full run restarts the stack and DROPS the Docker test database (it proves
// that data survives cup:down + cup:up and does not survive cup:reset).
// `npm run cup:smoke -- --quick` skips that part and leaves the data alone: the
// cup account ends in the cup or out of it as it was found, with the same balance.
//
// `npm run cup:smoke -- --cup` plays a whole cup instead, with the real processes
// and nobody at the tables: the six seeded accounts and three from `cup:fill`
// check in, the server starts the cup, `cup:short` makes its final one round, and
// the smoke waits for the payout (15 to 20 minutes), then checks the four places,
// the prizes, every balance, the revealed seed and the next cup. It drops nothing.
// While it waits, the six seeded accounts are connected as the game connects them
// and only listen: a table that stands still writes nothing to the server's log,
// so the smoke fails by itself when no table has said anything for 90 seconds.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { X509Certificate, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { join } from "node:path";

import WebSocket from "ws";

import {
  ROOT_CERTIFICATE_PATH,
  adminOrigin,
  gameOrigin,
  helperOrigin,
  lanAddress,
  productionCaddyfile,
  readSeedAccounts,
  repoRoot
} from "./env.mjs";

const REQUEST_TIMEOUT_MS = 15_000;
/**
 * How long a cup that is being played may send no table message to any of the
 * accounts that listen. A healthy cup is silent at most for the minute between
 * two stages, and for a move clock of 30 seconds inside one.
 */
const TABLE_SILENCE_LIMIT_MS = 90_000;
/** A connection that sends nothing for 30 seconds is closed by the server. */
const KEEP_ALIVE_MS = 10_000;
const quick = process.argv.includes("--quick");
const wholeCup = process.argv.includes("--cup");
if (quick && wholeCup) {
  console.error("Usage: cup:smoke [-- --quick | -- --cup]");
  process.exit(2);
}

/** One HTTP(S) request. With `ca`, the server certificate must chain to it. */
function request(url, { method = "GET", headers = {}, json, ca } = {}) {
  const target = new URL(url);
  const transport = target.protocol === "https:" ? https : http;
  const body = json === undefined ? undefined : JSON.stringify(json);
  return new Promise((resolve, reject) => {
    const outgoing = transport.request(
      target,
      {
        method,
        headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ca,
        agent: false,
        timeout: REQUEST_TIMEOUT_MS
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8")
          })
        );
      }
    );
    outgoing.on("timeout", () => outgoing.destroy(new Error(`no answer in time: ${method} ${url}`)));
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

/** Resolves when the WebSocket handshake (HTTP 101) completes. */
function openWebSocket(url, ca) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { ca, handshakeTimeout: REQUEST_TIMEOUT_MS });
    socket.once("open", () => {
      socket.close();
      resolve();
    });
    socket.once("unexpected-response", (_request, response) =>
      reject(new Error(`HTTP ${response.statusCode} instead of a WebSocket upgrade`))
    );
    socket.once("error", reject);
  });
}

/**
 * Connects an account as the game does, cup messages included, and calls `heard`
 * with every message of a cup table the server sends it; `lost` when the
 * connection ends by itself. The account only listens: being connected changes
 * nothing in play, its move clocks run out and the server plays its seat.
 * Returns what closes the connection.
 */
function listenToTables(player, ca, { heard, lost }) {
  const socket = new WebSocket(`${gameOrigin().replace("https:", "wss:")}/ws`, { ca, handshakeTimeout: REQUEST_TIMEOUT_MS });
  const say = (message) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(message));
  let closing = false;
  socket.on("open", () =>
    say({
      type: "HELLO",
      protocolVersion: "1",
      clientBuild: "cup-smoke",
      clientId: `cup-smoke-${player.username}`,
      authToken: player.token,
      capabilities: ["cup1"]
    })
  );
  const keepAlive = setInterval(() => say({ type: "PING", clientTime: Date.now() }), KEEP_ALIVE_MS);
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString());
    if (typeof message.type === "string" && message.type.startsWith("CUP_TABLE")) {
      heard(message);
    }
  });
  socket.on("error", (error) => lost(`${player.username}: ${error.message}`));
  socket.on("close", (code) => {
    clearInterval(keepAlive);
    if (!closing) {
      lost(`${player.username}: the server closed the connection (${code})`);
    }
  });
  return () => {
    closing = true;
    socket.close();
  };
}

/**
 * The path matchers that production sends to the game server, read from
 * deploy/Caddyfile.example, per origin. The Docker Caddyfile must route the same paths.
 */
function productionServerRoutes() {
  const text = readFileSync(productionCaddyfile, "utf8");
  const adminBlockStart = text.search(/^admin\./mu);
  assert.ok(adminBlockStart > 0, "admin site block not found in deploy/Caddyfile.example");
  const routes = { game: [], admin: [] };
  for (const match of text.matchAll(/^\s*reverse_proxy\s+(\/\S+)\s+127\.0\.0\.1:4000/gmu)) {
    (match.index > adminBlockStart ? routes.admin : routes.game).push(match[1]);
  }
  assert.ok(routes.game.length > 0 && routes.admin.length > 0, "no server routes parsed");
  return routes;
}

/** Only the game server answers with JSON and `no-store`; the Next.js apps answer with HTML. */
async function assertAnsweredByServer(origin, matcher, ca) {
  const path = matcher.replace("*", "cup-smoke-probe");
  const response = await request(`${origin}${path}`, { ca });
  const contentType = response.headers["content-type"] ?? "";
  assert.ok(
    contentType.startsWith("application/json") && response.headers["cache-control"] === "no-store",
    `${origin}${path} (production route ${matcher}) was not answered by the game server: ` +
      `HTTP ${response.status}, content-type "${contentType}"`
  );
}

function runStack(command) {
  const result = spawnSync(process.execPath, [join(repoRoot, "scripts/cup/stack.mjs"), command], {
    stdio: "inherit"
  });
  assert.equal(result.status, 0, `npm run cup:${command} failed`);
}

/** `npm run cup:<tool> -- <argument>`: what the tool said it did, from the line of JSON it ends with. */
function runTool(tool, argument) {
  const result = spawnSync(process.execPath, [join(repoRoot, "scripts/cup/stack.mjs"), tool, String(argument)], {
    encoding: "utf8"
  });
  assert.equal(result.status, 0, `npm run cup:${tool} failed: ${result.stderr}`);
  const said = JSON.parse(result.stdout.trim().split("\n").at(-1));
  assert.equal(typeof said.cupId, "string", `cup:${tool} did not say what it did`);
  return said;
}

/** `npm run cup:near`: the start of the open cup, brought to the first whole minute at least `seconds` away. */
function bringStartNear(seconds) {
  const { cupId, startsAt } = runTool("near", seconds);
  assert.ok(Number.isSafeInteger(startsAt), "cup:near did not say what it did");
  return { cupId, startsAt };
}

/**
 * What the four places of a final get from `pool`, champion first: 50, 25, 15
 * and 10 of a hundred in whole coins, and what the rounding leaves to the champion.
 * Worked out here on its own, to be compared with what the server says and pays.
 */
function prizesOf(pool) {
  const shares = [50, 25, 15, 10].map((weight) => Math.floor((pool * weight) / 100));
  shares[0] += pool - shares.reduce((sum, share) => sum + share, 0);
  return shares;
}

const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

/** Asks again and again until the answer passes, at most for `timeoutMs`; returns the answer that passed. */
async function until(ask, passes, timeoutMs, everyMs = 250) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const answer = await ask();
    if (passes(answer)) {
      return answer;
    }
    assert.ok(Date.now() < deadline, `still not so after ${timeoutMs} ms: ${JSON.stringify(answer.cup ?? answer)}`);
    await sleep(everyMs);
  }
}

async function login(account, ca) {
  const response = await request(`${gameOrigin()}/auth/login`, {
    method: "POST",
    json: { username: account.username, password: account.password },
    ca
  });
  assert.equal(response.status, 200, `login of ${account.username} answered HTTP ${response.status}`);
  const { token } = JSON.parse(response.body);
  assert.equal(typeof token, "string");
  return token;
}

/** HTTP status and username that `/auth/me` gives for a session token. */
async function whoAmI(token, ca) {
  const response = await request(`${gameOrigin()}/auth/me`, {
    headers: { authorization: `Bearer ${token}` },
    ca
  });
  return {
    status: response.status,
    username: response.status === 200 ? JSON.parse(response.body).user.username : undefined
  };
}

/** The coin balance `/auth/me` reports: the wallet's own word, not the cup's. */
async function balanceOf(token, ca) {
  const response = await request(`${gameOrigin()}/auth/me`, {
    headers: { authorization: `Bearer ${token}` },
    ca
  });
  assert.equal(response.status, 200, `/auth/me answered HTTP ${response.status}`);
  const { balance } = JSON.parse(response.body);
  assert.ok(Number.isSafeInteger(balance), "/auth/me reported no balance");
  return balance;
}

/** Every cup answer the smoke saw, to check that none carries a seed it must not. */
const cupBodies = [];

/**
 * A cup's seed is told only once the cup is over, and then only as the `seed`
 * of the cup told as `last`. Checks every answer seen so far. With `revealed`
 * (a cup's id and its seed, once it was told), also that this seed is in no
 * answer in any other place, and in none that was made of another cup.
 */
function assertSeedsKept(revealed) {
  assert.ok(cupBodies.length > 0);
  for (const body of cupBodies) {
    const { last, ...rest } = JSON.parse(body);
    const outside = JSON.stringify(rest);
    assert.doesNotMatch(outside, /"seed"/u, "an answer names a seed outside the cup that is over");
    assert.ok(last === undefined || last.state === "paid" || last.state === "refunded", "a cup that is not over is told as the last one");
    if (revealed !== undefined) {
      assert.ok(!outside.includes(revealed.seed), "the seed is in an answer, outside the cup that is over");
      assert.ok(last?.seed !== revealed.seed || last.id === revealed.cupId, "the seed is told as another cup's");
    }
  }
}

/** The seed told of a cup that is over is the one its commitment was made of: SHA-256 of its bytes. */
function assertSeedRevealed(last, commitment) {
  assert.match(last.seed, /^[0-9a-f]{64}$/u, "the cup that is over has no seed");
  assert.equal(last.seedCommitment, commitment, "the commitment changed after check-in");
  assert.equal(sha256Hex(Buffer.from(last.seed, "hex")), commitment, "the seed is not the one that was committed to");
}

/** One call to a cup route; `body` is the parsed JSON. */
async function cupCall(method, path, { token, json, ca }) {
  const response = await request(`${gameOrigin()}${path}`, {
    method,
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    json,
    ca
  });
  cupBodies.push(response.body);
  return { status: response.status, body: JSON.parse(response.body) };
}

/** The current cup as the account sees it. */
async function cupView(token, ca) {
  const response = await cupCall("GET", "/cup/current", { token, ca });
  assert.equal(response.status, 200, `GET /cup/current answered HTTP ${response.status}`);
  return response.body;
}

/** register, withdraw or check-in for the given cup; fails unless the cup accepted it. */
async function cupCommand(name, cupId, token, ca) {
  const response = await cupCall("POST", `/cup/${name}`, { token, json: { cupId }, ca });
  assert.equal(
    response.status,
    200,
    `POST /cup/${name} answered HTTP ${response.status} ${JSON.stringify(response.body)}`
  );
  return response.body;
}

async function fetchRootCertificate() {
  const url = `${helperOrigin()}${ROOT_CERTIFICATE_PATH}`;
  let response;
  try {
    response = await request(url);
  } catch (error) {
    if (error.code === "ECONNREFUSED") {
      throw new Error(`nothing listens at ${helperOrigin()}. Start the stack: npm run cup:up`, {
        cause: error
      });
    }
    throw error;
  }
  assert.equal(response.status, 200, `${url} answered HTTP ${response.status}`);
  assert.ok(new X509Certificate(response.body).ca, "the served certificate is not a CA certificate");
  return response.body;
}

let passed = 0;
async function check(name, run) {
  try {
    await run();
  } catch (error) {
    console.error(`not ok - ${name}\n  ${error.message}`);
    process.exit(1);
  }
  passed += 1;
  console.log(`ok - ${name}`);
}

const account = readSeedAccounts()[0];
const lan = await lanAddress();
let ca;
let token;

await check("Caddy serves its root certificate", async () => {
  ca = await fetchRootCertificate();
});

await check("web client answers on the game origin over verified TLS", async () => {
  const response = await request(`${gameOrigin()}/`, { ca });
  assert.equal(response.status, 200);
  assert.match(response.body, /<title>[^<]*Domino Poker/u);
  // Caddy removes HSTS here: with a trusted certificate it would force HTTPS on
  // every localhost port and break local development on http://localhost:3000.
  assert.equal(response.headers["strict-transport-security"], undefined, "HSTS must not reach the browser");
});

await check("admin portal answers on the admin origin over verified TLS", async () => {
  const response = await request(`${adminOrigin()}/`, { ca });
  assert.equal(response.status, 200);
  assert.match(response.body, /<title>[^<]*Admin/u);
  assert.match(response.headers["x-robots-tag"] ?? "", /noindex/u);
});

await check("game server is healthy and uses PostgreSQL", async () => {
  const response = await request(`${helperOrigin()}/health`);
  assert.equal(response.status, 200);
  // `db` is reported only in PostgreSQL mode; the SQLite path answers { ok: true }.
  assert.deepEqual(JSON.parse(response.body), { ok: true, db: true });
});

await check("every production server route reaches the game server", async () => {
  const routes = productionServerRoutes();
  for (const matcher of routes.game) {
    await assertAnsweredByServer(gameOrigin(), matcher, ca);
  }
  for (const matcher of routes.admin) {
    await assertAnsweredByServer(adminOrigin(), matcher, ca);
  }
  const metrics = await request(`${gameOrigin()}/metrics`, { ca });
  assert.equal(metrics.status, 403, "/metrics must stay closed on the game origin, like production");
});

await check("WebSocket handshake completes on /ws", async () => {
  await openWebSocket(`${gameOrigin().replace("https:", "wss:")}/ws`, ca);
});

await check(`seeded account ${account.username} logs in`, async () => {
  token = await login(account, ca);
  assert.deepEqual(await whoAmI(token, ca), { status: 200, username: account.username });
});

// --- Weekly Cup: registration and money, through Caddy ---
// A different account than the one a person plays with: the last one in the seed file.
const cupAccount = readSeedAccounts().at(-1);
let cupToken;
/** The cup, the fee and what the account must have after the checks: used again after the restart. */
let cupExpectation;

await check("the Weekly Cup is on: anyone can see the current cup", async () => {
  const { cup, me } = await cupView(undefined, ca);
  assert.equal(me, undefined, "an anonymous caller was told about an account");
  assert.match(cup.id, /^cup-\d{4}-W\d{2}$/u);
  assert.ok(cup.entryFee > 0 && cup.startsAt > cup.checkInOpensAt);
  assert.equal(cup.prizePool, cup.guarantee + cup.entryFee * cup.entries, "prize pool");
  assert.deepEqual(cup.prizes, prizesOf(cup.prizePool), "the prizes of the four places");
  assert.equal(cup.cancelReason, null);
  assert.equal(
    cup.seedCommitment === null,
    cup.state === "registration",
    "the seed commitment is published exactly from check-in on"
  );
});

await check(`seeded account ${cupAccount.username} sees its own entry, balance and actions`, async () => {
  cupToken = await login(cupAccount, ca);
  const { me } = await cupView(cupToken, ca);
  assert.equal(me.balance, await balanceOf(cupToken, ca), "the cup and the wallet disagree about the balance");
  assert.deepEqual(Object.keys(me.actions).sort(), ["checkIn", "register", "withdraw"]);
});

const cupBefore = await cupView(cupToken, ca);
// Withdrawing, which the checks need, is possible only until check-in opens.
const withdrawOpen = cupBefore.cup.state === "registration" && cupBefore.now < cupBefore.cup.checkInOpensAt;
if (!withdrawOpen) {
  console.log(
    `skip - Weekly Cup money checks: the cup is in "${cupBefore.cup.state}" and withdrawing is closed. ` +
      "They need a cup that is open for registration: npm run cup:reset, then npm run cup:up."
  );
} else {
  const { id: cupId, entryFee: fee } = cupBefore.cup;
  const wasIn = cupBefore.me.entry?.state === "registered";
  let start;
  let attempt;

  await check("the account starts outside the cup with enough coins for the fee", async () => {
    const view = wasIn ? await cupCommand("withdraw", cupId, cupToken, ca) : cupBefore;
    start = await balanceOf(cupToken, ca);
    attempt = view.me.entry?.attempt ?? 0;
    assert.notEqual(view.me.entry?.state, "registered");
    assert.ok(start >= fee, `balance ${start} does not cover the fee ${fee}: check "extraCoins" in the seed file`);
    assert.deepEqual(view.me.actions.register, { allowed: true });
  });

  await check("registering takes exactly the entry fee", async () => {
    const entriesBefore = (await cupView(cupToken, ca)).cup.entries;
    const view = await cupCommand("register", cupId, cupToken, ca);
    assert.deepEqual(view.me.entry, { state: "registered", attempt: attempt + 1 });
    assert.equal(view.cup.entries, entriesBefore + 1);
    assert.equal(view.cup.prizePool, view.cup.guarantee + fee * view.cup.entries);
    assert.equal(await balanceOf(cupToken, ca), start - fee);
  });

  await check("registering again takes nothing more", async () => {
    const view = await cupCommand("register", cupId, cupToken, ca);
    assert.deepEqual(view.me.entry, { state: "registered", attempt: attempt + 1 });
    assert.equal(await balanceOf(cupToken, ca), start - fee);
  });

  await check("a refusal is a code: check-in is not open yet", async () => {
    const response = await cupCall("POST", "/cup/check-in", { token: cupToken, json: { cupId }, ca });
    assert.deepEqual(response, { status: 409, body: { error: "CUP_CHECK_IN_NOT_OPEN" } });
  });

  await check("withdrawing returns the whole fee", async () => {
    const view = await cupCommand("withdraw", cupId, cupToken, ca);
    assert.deepEqual(view.me.entry, { state: "withdrawn", attempt: attempt + 1 });
    assert.equal(await balanceOf(cupToken, ca), start);
  });

  await check("registering after a withdrawal is a second attempt, with one fee held in the end", async () => {
    const view = await cupCommand("register", cupId, cupToken, ca);
    assert.deepEqual(view.me.entry, { state: "registered", attempt: attempt + 2 });
    assert.equal(await balanceOf(cupToken, ca), start - fee);
    cupExpectation = { cupId, entry: view.me.entry, balance: start - fee, start, wasIn };
  });

  await check("a cup route needs a signed-in account to change anything", async () => {
    const response = await cupCall("POST", "/cup/withdraw", { json: { cupId }, ca });
    assert.deepEqual(response, { status: 401, body: { error: "unauthorized" } });
    assert.equal(await balanceOf(cupToken, ca), start - fee);
  });
}

await check("no cup answer carries a seed, except of a cup that is over", async () => {
  assertSeedsKept();
});

if (lan === undefined) {
  console.log("skip - no LAN address found, the phone path was not checked");
} else {
  await check(`game origin answers on the LAN address ${lan} with a valid certificate`, async () => {
    const response = await request(`${gameOrigin(lan)}/`, { ca });
    assert.equal(response.status, 200);
    await openWebSocket(`${gameOrigin(lan).replace("https:", "wss:")}/ws`, ca);
    const certificate = await request(`${helperOrigin(lan)}${ROOT_CERTIFICATE_PATH}`);
    assert.equal(certificate.body, ca, "the phone would download a different root certificate");
  });
}

/** The six seeded accounts, signed in and registered; `start` is the balance each had before the cup took its fee. */
const players = [];
/** The cup the conductor checks are about, the instant it was brought to, and the commitment published at check-in. */
let near;
let commitment;

/** Brings every seeded account into the cup, the start near, and the cup into check-in. */
async function toCheckIn(cupId, fee, seconds) {
  await check("all six seeded accounts are registered, and nobody else is", async () => {
    for (const seeded of readSeedAccounts()) {
      const known = { [account.username]: token, [cupAccount.username]: cupToken }[seeded.username];
      const session = known ?? (await login(seeded, ca));
      const view = await cupCommand("register", cupId, session, ca);
      assert.equal(view.me.entry.state, "registered");
      const balance = await balanceOf(session, ca);
      players.push({ username: seeded.username, token: session, balance, start: balance + fee });
    }
    const { cup } = await cupView(undefined, ca);
    assert.equal(
      cup.entries,
      players.length,
      "accounts outside the seed file are in the cup: start from an empty database (npm run cup:reset)"
    );
  });

  await check("cup:near brings the start near, and check-in opens with the seed's commitment published", async () => {
    near = bringStartNear(seconds);
    assert.equal(near.cupId, cupId, "cup:near moved another cup");
    const { cup } = await until(() => cupView(undefined, ca), (view) => view.cup.state === "check_in", 10_000);
    assert.equal(cup.startsAt, near.startsAt);
    assert.match(cup.seedCommitment, /^[0-9a-f]{64}$/u);
    commitment = cup.seedCommitment;
  });
}

/** Next week's cup is everyone's current cup once `cupId` is over: open, empty, and with no seed yet. */
async function assertNextCupOpen(cupId, session) {
  const view = await cupView(session, ca);
  assert.notEqual(view.cup.id, cupId, "the cup that is over is still the current cup");
  assert.match(view.cup.id, /^cup-\d{4}-W\d{2}$/u);
  assert.deepEqual([view.cup.state, view.cup.entries, view.cup.seedCommitment], ["registration", 0, null]);
  assert.ok(view.cup.startsAt > Date.now(), "the next cup has started already");
  assert.equal(view.me.entry, null);
  assert.deepEqual(view.me.actions.register, { allowed: true }, "the next cup does not take a registration");
  return view;
}

if (quick) {
  console.log("skip - restart and reset checks (--quick)");
  if (cupExpectation !== undefined && !cupExpectation.wasIn) {
    await check("the cup account is left outside the cup, with the balance it started with", async () => {
      await cupCommand("withdraw", cupExpectation.cupId, cupToken, ca);
      assert.equal(await balanceOf(cupToken, ca), cupExpectation.start);
    });
  }
} else if (wholeCup) {
  // --- Weekly Cup: a whole cup, from registration to its payout. The server plays it; the smoke only watches. ---
  await check("a cup is open for registration, as a whole cup needs", async () => {
    assert.ok(
      cupExpectation !== undefined,
      "if a cup is being played, wait until it is over; or start over: npm run cup:reset, then npm run cup:up"
    );
  });
  const { cupId } = cupExpectation;
  const fee = cupBefore.cup.entryFee;
  const FILL = 3;
  let last;

  // Forty seconds at least: the three accounts of cup:fill are made and checked in inside the window.
  await toCheckIn(cupId, fee, 40);

  await check("all nine check in: the six through the cup's routes, three test accounts by cup:fill", async () => {
    for (const player of players) {
      const view = await cupCommand("check-in", cupId, player.token, ca);
      assert.equal(view.me.entry.state, "checked_in");
    }
    const filled = runTool("fill", FILL);
    assert.deepEqual([filled.cupId, filled.accounts, filled.checkedIn], [cupId, FILL, FILL]);
    const { cup } = await cupView(undefined, ca);
    assert.deepEqual([cup.entries, cup.checkedIn], [players.length + FILL, players.length + FILL]);
    assert.deepEqual(cup.prizes, prizesOf(cup.guarantee + fee * cup.entries));
  });

  await check("at its start instant the server starts the cup by itself, and every account has a table", async () => {
    await sleep(near.startsAt - Date.now());
    const { cup } = await until(() => cupView(undefined, ca), (view) => view.cup.state !== "check_in", 15_000, 250);
    const lateMs = Date.now() - near.startsAt;
    assert.equal(cup.state, "running", `the cup is "${cup.state}" after its start`);
    for (const player of players) {
      const { me } = await cupView(player.token, ca);
      assert.equal(me.entry.state, "playing", player.username);
      assert.deepEqual([me.standing.kind, me.standing.stage], ["playing", 0], player.username);
    }
    console.log(`     seen running ${lateMs} ms after the start instant`);
  });

  await check("cup:short makes the final one round", async () => {
    const short = runTool("short", 1);
    assert.equal(short.cupId, cupId);
    assert.equal(short.rounds, 1);
    assert.equal(short.stages.at(-1)?.rule, "final", "the final was drawn already");
  });

  await check("the server plays the cup to its payout (nobody plays: every seat is played by the server)", async () => {
    const LIMIT_MS = 40 * 60_000;
    let said = 0;
    // What the tables say, to notice one that stands still: the last message, when it came, and how many there were.
    const tables = { messages: 0, at: Date.now(), last: "none yet", lost: undefined };
    const hangUps = players.map((player) =>
      listenToTables(player, ca, {
        heard: (message) => {
          tables.messages += 1;
          tables.at = Date.now();
          tables.last = `${message.type} of stage ${message.stage}, table ${message.tableNo}`;
        },
        lost: (how) => {
          tables.lost ??= how;
        }
      })
    );
    for (;;) {
      const view = await cupView(undefined, ca);
      if (view.last?.id === cupId) {
        last = view.last;
        break;
      }
      const minutes = Math.floor((Date.now() - near.startsAt) / 60_000);
      assert.equal(view.cup.id, cupId, "another cup is current, and this one is not told as the last");
      assert.ok(["running", "finished"].includes(view.cup.state), `the cup is "${view.cup.state}"`);
      assert.ok(Date.now() - near.startsAt < LIMIT_MS, `the cup is not paid ${minutes} minutes after its start`);
      assert.equal(tables.lost, undefined, `a connection that listened to the tables was lost: ${tables.lost}`);
      const silentMs = Date.now() - tables.at;
      assert.ok(
        view.cup.state !== "running" || silentMs < TABLE_SILENCE_LIMIT_MS,
        `a table stands still: no table has said anything for ${Math.round(silentMs / 1000)} seconds ` +
          `(${minutes} minutes after the start; ${tables.messages} table messages so far; the last was ${tables.last}). ` +
          "The server's log does not say so; look at the tables: docker compose -f deploy/docker-compose.yml logs server"
      );
      if (minutes > said) {
        said = minutes;
        // Where the six seeded accounts are says how far the cup is.
        const standings = [];
        for (const player of players) {
          const { me } = await cupView(player.token, ca);
          standings.push(me.standing === undefined ? "?" : me.standing.kind === "playing" ? `stage ${me.standing.stage}` : me.standing.kind);
        }
        const counted = [...new Set(standings)].map((kind) => `${standings.filter((one) => one === kind).length} ${kind}`).join(", ");
        console.log(`     ${String(minutes).padStart(2)} min: ${view.cup.state}; the seeded accounts: ${counted}; ${tables.messages} table messages`);
      }
      await sleep(5_000);
    }
    hangUps.forEach((hangUp) => hangUp());
    assert.ok(tables.messages > 0, "the cup was played and no table said anything to the accounts at it");
    assert.equal(last.state, "paid", `the cup ended "${last.state}"`);
    console.log(`     paid ${((Date.now() - near.startsAt) / 60_000).toFixed(1)} minutes after the start instant`);
  });

  await check("the paid cup: its field, its pool, and the four places of its final with the prizes that split the pool", async () => {
    const pool = cupBefore.cup.guarantee + fee * (players.length + FILL);
    assert.equal(last.fieldSize, players.length + FILL);
    assert.equal(last.prizePool, pool);
    assert.deepEqual(last.places.map((place) => place.place), [1, 2, 3, 4]);
    assert.deepEqual(last.places.map((place) => place.prize), prizesOf(pool));
    assert.equal(last.places.reduce((sum, place) => sum + place.prize, 0), pool, "the prizes do not add up to the pool");
    assert.equal(new Set(last.places.map((place) => place.name)).size, 4, "one account holds two places");
    for (const place of last.places) {
      console.log(`     place ${place.place}: ${place.name}, ${place.prize} coins`);
    }
  });

  await check("every seeded account's balance changed by exactly the fee and its prize, and each is told what the cup meant to it", async () => {
    for (const player of players) {
      const place = last.places.find((one) => one.name === player.username);
      const { me } = await cupView(player.token, ca);
      assert.equal(await balanceOf(player.token, ca), player.start - fee + (place?.prize ?? 0), `balance of ${player.username}`);
      if (place === undefined) {
        assert.equal(me.last.kind, "eliminated", player.username);
      } else {
        assert.deepEqual(me.last, { kind: "finalist", place: place.place, prize: place.prize }, player.username);
      }
    }
  });

  await check("the seed is revealed, it is the one committed to at check-in, and no answer held it before the cup was over", async () => {
    assertSeedRevealed(last, commitment);
    assertSeedsKept({ cupId, seed: last.seed });
  });

  await check("next week's cup is the current cup and is open for registration", async () => {
    await assertNextCupOpen(cupId, cupToken);
  });
  console.log("skip - restart and reset checks (--cup)");
} else {
  // --- Weekly Cup: the conductor. The server cancels and refunds the cup; the smoke only watches. ---
  if (cupExpectation === undefined) {
    console.log(
      "skip - Weekly Cup conductor checks: they need a cup that is open for registration: " +
        "npm run cup:reset, then npm run cup:up."
    );
  } else {
    const { cupId } = cupExpectation;
    const fee = cupBefore.cup.entryFee;
    let last;

    await toCheckIn(cupId, fee, 20);

    await check("three accounts check in: fewer than the nine a cup needs", async () => {
      for (const player of players.slice(0, 3)) {
        const view = await cupCommand("check-in", cupId, player.token, ca);
        assert.equal(view.me.entry.state, "checked_in");
      }
      const { cup } = await cupView(undefined, ca);
      assert.deepEqual([cup.entries, cup.checkedIn], [6, 3]);
    });

    await check("at its start instant the server cancels the cup by itself, and returns every fee", async () => {
      await sleep(near.startsAt - Date.now());
      // Cancelled and refunded come within the same second: the cup is over when it is told as the last one.
      const view = await until(() => cupView(undefined, ca), (answer) => answer.last?.id === cupId, 15_000, 100);
      const lateMs = Date.now() - near.startsAt;
      last = view.last;
      assert.deepEqual([last.state, last.cancelReason, last.fieldSize], ["refunded", "below_min_field", 3]);
      assert.ok(lateMs < 5_000, `the cup was refunded only ${lateMs} ms after its start`);
      console.log(`     seen refunded ${lateMs} ms after the start instant`);
    });

    await check("a refunded cup: all six balances are what they were before the fee, and each account is told so", async () => {
      for (const player of players) {
        const view = await cupView(player.token, ca);
        assert.deepEqual(view.me.last, { kind: "refunded", amount: fee }, player.username);
        assert.equal(view.me.standing, undefined, "an account of a cup that was never drawn has a standing");
        assert.equal(await balanceOf(player.token, ca), player.start, `balance of ${player.username}`);
      }
      assert.equal(await balanceOf(cupToken, ca), cupExpectation.start, "the cup account's balance before the smoke");
      const refused = await cupCall("POST", "/cup/withdraw", { token: players[0].token, json: { cupId }, ca });
      assert.deepEqual(refused, { status: 409, body: { error: "CUP_NOT_CURRENT" } });
    });

    await check("the seed is revealed, it is the one committed to at check-in, and no answer held it before the cup was over", async () => {
      assertSeedRevealed(last, commitment);
      assertSeedsKept({ cupId, seed: last.seed });
    });

    await check("next week's cup is the current cup and is open for registration", async () => {
      const view = await assertNextCupOpen(cupId, cupToken);
      // The restart below must find the same.
      cupExpectation = { cupId: view.cup.id, entry: null, balance: cupExpectation.start, state: "registration", last };
    });
  }

  await check("data survives cup:down + cup:up", async () => {
    runStack("down");
    runStack("up");
    assert.deepEqual(await whoAmI(token, ca), { status: 200, username: account.username });
    if (cupExpectation !== undefined) {
      const view = await cupView(cupToken, ca);
      assert.equal(view.cup.id, cupExpectation.cupId, "another cup is current after the restart");
      assert.equal(view.cup.state, cupExpectation.state ?? view.cup.state, "the cup's state did not survive the restart");
      assert.deepEqual(view.me.entry, cupExpectation.entry, "the cup entry did not survive the restart");
      assert.equal(await balanceOf(cupToken, ca), cupExpectation.balance, "the balance did not survive the restart");
      if (cupExpectation.last !== undefined) {
        assert.deepEqual(view.last, cupExpectation.last, "the refunded cup did not survive the restart");
      }
    }
  });

  await check("data does not survive cup:reset, and cup:up seeds the accounts again", async () => {
    runStack("reset");
    runStack("up");
    assert.equal((await whoAmI(token, ca)).status, 401, "the old session outlived the reset");
    assert.equal(await fetchRootCertificate(), ca, "the reset replaced Caddy's root certificate");
    token = await login(account, ca);
    const view = await cupView(await login(cupAccount, ca), ca);
    assert.equal(view.me.entry, null, "a cup entry outlived the reset");
    assert.equal(view.cup.entries, 0, "the new cup is not empty");
    assert.equal(view.last, undefined, "a settled cup outlived the reset");
  });
}

console.log(`\ncup:smoke passed (${passed} checks).`);
