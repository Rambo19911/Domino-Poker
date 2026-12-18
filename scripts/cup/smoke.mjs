// npm run cup:smoke - proves the Docker test environment from the host, through
// Caddy only: the same doors a browser uses. TLS is verified against Caddy's own
// root certificate, so a wrong or missing certificate fails the check.
//
// It also proves the Weekly Cup's money through the same doors: a seeded account
// registers, the balance drops by exactly the entry fee, and so on (see below).
//
// The full run also proves the conductor: it brings the start of the cup near,
// checks three of the six seeded accounts in, and waits for the server to cancel
// the cup at its start by itself, since fewer than nine came.
//
// The full run restarts the stack and DROPS the Docker test database (it proves
// that data survives cup:down + cup:up and does not survive cup:reset).
// `npm run cup:smoke -- --quick` skips that part and leaves the data alone: the
// cup account ends in the cup or out of it as it was found, with the same balance.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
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
const quick = process.argv.includes("--quick");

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

/** `npm run cup:near`: the start of the open cup, brought to the first whole minute at least `seconds` away. */
function bringStartNear(seconds) {
  const result = spawnSync(process.execPath, [join(repoRoot, "scripts/cup/stack.mjs"), "near", String(seconds)], {
    encoding: "utf8"
  });
  assert.equal(result.status, 0, `npm run cup:near failed: ${result.stderr}`);
  const { cupId, startsAt } = JSON.parse(result.stdout.trim().split("\n").at(-1));
  assert.ok(typeof cupId === "string" && Number.isSafeInteger(startsAt), "cup:near did not say what it did");
  return { cupId, startsAt };
}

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

/** Every cup answer the smoke saw, to check at the end that none carries the seed. */
const cupBodies = [];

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

await check("no cup answer carries the seed", async () => {
  assert.ok(cupBodies.length > 0);
  for (const body of cupBodies) {
    assert.doesNotMatch(body, /"seed"/u);
  }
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

if (quick) {
  console.log("skip - restart and reset checks (--quick)");
  if (cupExpectation !== undefined && !cupExpectation.wasIn) {
    await check("the cup account is left outside the cup, with the balance it started with", async () => {
      await cupCommand("withdraw", cupExpectation.cupId, cupToken, ca);
      assert.equal(await balanceOf(cupToken, ca), cupExpectation.start);
    });
  }
} else {
  // --- Weekly Cup: the conductor. The server plays the cup; the smoke only watches. ---
  if (cupExpectation === undefined) {
    console.log(
      "skip - Weekly Cup conductor checks: they need a cup that is open for registration: " +
        "npm run cup:reset, then npm run cup:up."
    );
  } else {
    const { cupId } = cupExpectation;
    /** The six seeded accounts, signed in: the first three will check in. */
    const players = [];
    let near;

    await check("all six seeded accounts are registered, and nobody else is", async () => {
      for (const seeded of readSeedAccounts()) {
        const known = { [account.username]: token, [cupAccount.username]: cupToken }[seeded.username];
        const session = known ?? (await login(seeded, ca));
        const view = await cupCommand("register", cupId, session, ca);
        assert.equal(view.me.entry.state, "registered");
        players.push({ username: seeded.username, token: session, balance: await balanceOf(session, ca) });
      }
      const { cup } = await cupView(undefined, ca);
      assert.equal(
        cup.entries,
        players.length,
        "accounts outside the seed file are in the cup: start from an empty database (npm run cup:reset)"
      );
    });

    await check("cup:near brings the start near, and check-in opens with the seed's commitment published", async () => {
      near = bringStartNear(20);
      assert.equal(near.cupId, cupId, "cup:near moved another cup");
      const { cup } = await until(() => cupView(undefined, ca), (view) => view.cup.state === "check_in", 10_000);
      assert.equal(cup.startsAt, near.startsAt);
      assert.match(cup.seedCommitment, /^[0-9a-f]{64}$/u);
    });

    await check("three accounts check in: fewer than the nine a cup needs", async () => {
      for (const player of players.slice(0, 3)) {
        const view = await cupCommand("check-in", cupId, player.token, ca);
        assert.equal(view.me.entry.state, "checked_in");
      }
      const { cup } = await cupView(undefined, ca);
      assert.deepEqual([cup.entries, cup.checkedIn], [6, 3]);
    });

    await check("at its start instant the server cancels the cup by itself", async () => {
      await sleep(near.startsAt - Date.now());
      const { cup } = await until(() => cupView(undefined, ca), (view) => view.cup.state !== "check_in", 15_000, 100);
      const lateMs = Date.now() - near.startsAt;
      assert.equal(cup.state, "cancelled", `the cup is "${cup.state}" after its start`);
      assert.ok(lateMs < 5_000, `the cup was cancelled only ${lateMs} ms after its start`);
      console.log(`     seen cancelled ${lateMs} ms after the start instant`);
    });

    await check("a cancelled cup: who checked in and who did not, every fee still held, every command refused", async () => {
      for (const [index, player] of players.entries()) {
        const view = await cupView(player.token, ca);
        assert.equal(view.cup.id, cupId);
        assert.equal(view.me.entry.state, index < 3 ? "checked_in" : "no_show", player.username);
        assert.equal(view.me.standing, undefined, "an account of a cup that was never drawn has a standing");
        assert.deepEqual(
          [view.me.actions.register.allowed, view.me.actions.withdraw.allowed, view.me.actions.checkIn.allowed],
          [false, false, false]
        );
        // Refunds of a cancelled cup are not built yet: until then the fee is held.
        assert.equal(await balanceOf(player.token, ca), player.balance, `balance of ${player.username}`);
      }
      const refused = await cupCall("POST", "/cup/withdraw", { token: players[0].token, json: { cupId }, ca });
      assert.equal(refused.status, 409);
      assert.match(refused.body.error, /^CUP_/u);
      // The restart below must find the same: a cancelled cup stays the current cup.
      const mine = await cupView(cupToken, ca);
      cupExpectation = { ...cupExpectation, entry: mine.me.entry, state: "cancelled" };
      // Check-in gave the cup a seed: still no answer carries it.
      for (const body of cupBodies) {
        assert.doesNotMatch(body, /"seed"/u);
      }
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
      assert.equal(await balanceOf(cupToken, ca), cupExpectation.balance, "the fee did not survive the restart");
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
  });
}

console.log(`\ncup:smoke passed (${passed} checks).`);
