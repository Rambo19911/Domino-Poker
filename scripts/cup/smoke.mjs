// npm run cup:smoke - proves the Docker test environment from the host, through
// Caddy only: the same doors a browser uses. TLS is verified against Caddy's own
// root certificate, so a wrong or missing certificate fails the check.
//
// The full run restarts the stack and DROPS the Docker test database (it proves
// that data survives cup:down + cup:up and does not survive cup:reset).
// `npm run cup:smoke -- --quick` skips that part and leaves the data alone.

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
} else {
  await check("data survives cup:down + cup:up", async () => {
    runStack("down");
    runStack("up");
    assert.deepEqual(await whoAmI(token, ca), { status: 200, username: account.username });
  });

  await check("data does not survive cup:reset, and cup:up seeds the accounts again", async () => {
    runStack("reset");
    runStack("up");
    assert.equal((await whoAmI(token, ca)).status, 401, "the old session outlived the reset");
    assert.equal(await fetchRootCertificate(), ca, "the reset replaced Caddy's root certificate");
    token = await login(account, ca);
  });
}

console.log(`\ncup:smoke passed (${passed} checks).`);
