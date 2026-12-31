// npm run test:all - every test of the repository, those included that the usual commands skip.
//
// `npm run test` has no PostgreSQL, and `npm run test:web` builds the client without the Weekly
// Challenge and Classic Domino, so each skips what it cannot run. Here a throwaway PostgreSQL runs
// in Docker, and the browser tests run on the site with both games, as it is live, and All Fives; the specs that
// leave something out there run again on a site without the games. At the end every test that no
// run has executed is named, and fails the command unless NOT_HERE gives the reason. The output of
// each step is in .cache/test-all.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

import { withDatabases } from "./test-database.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = join(root, ".cache", "test-all");

/** Tests that no run here executes, by a part of their name, and where they do run. */
const NOT_HERE = {
  "reviewQuality.test.ts": "takes hours, after a change of the review's search: node scripts/review-quality.mjs",
  ...(process.platform === "win32"
    ? {
        "the current link is flipped, also over a leftover of a killed flip": "needs Linux: npm run update:vps -- full",
        "goes on with its job when systemd tells it to stop": "Windows has no signals: in CI"
      }
    : {})
};

/** name -> did any run execute it */
const executed = new Map();
const neverExecuted = () => [...executed].filter(([, ran]) => !ran).map(([test]) => test);
const failed = [];

/** Runs one command; its output goes to a file, and its end is shown when it fails. */
async function step(name, command, { cwd = ".", env = {} } = {}) {
  const started = Date.now();
  const chunks = [];
  const code = await new Promise((resolve) => {
    const child = spawn(command, { cwd: join(root, cwd), env: { ...process.env, ...env }, shell: true });
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => chunks.push(chunk));
    child.on("close", resolve);
  });
  const text = Buffer.concat(chunks).toString("utf8");
  writeFileSync(join(output, `${name}.log`), text);
  console.log(`${code === 0 ? "ok    " : "FAILED"} ${name} (${Math.round((Date.now() - started) / 1000)} s)`);
  if (code !== 0) {
    failed.push(name);
    console.log(text.split("\n").slice(-60).join("\n"));
  }
}

function record(test, ran) {
  executed.set(test, ran || executed.get(test) === true);
}

async function vitest(name, cwd, { args = "", env = {} } = {}) {
  const report = join(output, `${name}.json`);
  await step(name, `npx vitest run ${args} --reporter=default --reporter=json --outputFile.json="${report}"`, { cwd, env });
  if (!existsSync(report)) return;
  for (const file of JSON.parse(readFileSync(report, "utf8")).testResults) {
    for (const test of file.assertionResults) {
      record(`${relative(root, file.name)}: ${test.fullName}`, test.status === "passed" || test.status === "failed");
    }
  }
}

async function browser(name, { args = "", env = {} } = {}) {
  const report = join(output, `${name}.json`);
  // Ports of their own: a dev server that already runs on 3000 may be built without the games.
  const ports = { E2E_WEB_PORT: "3141", E2E_SERVER_PORT: "4141" };
  await step(name, `npx playwright test ${args} --reporter=list,json`, { env: { ...ports, ...env, PLAYWRIGHT_JSON_OUTPUT_NAME: report } });
  if (!existsSync(report)) return;
  const visit = (suite) => {
    for (const inner of suite.suites ?? []) visit(inner);
    for (const spec of suite.specs) {
      for (const test of spec.tests) record(`tests/e2e/${spec.file}:${spec.line}: ${spec.title}`, test.status !== "skipped");
    }
  };
  for (const suite of JSON.parse(readFileSync(report, "utf8")).suites) visit(suite);
}

function workspacesWithTests() {
  const read = (path) => JSON.parse(readFileSync(join(root, path, "package.json"), "utf8"));
  return read(".").workspaces.filter((path) => read(path).scripts?.test === "vitest run");
}

async function everything(address) {
  const database = { TEST_POSTGRES_DATABASE_URL: address("domino_test") };
  // One step at a time: beside the browsers the PostgreSQL tests took eight times as long, and ran out of theirs.
  for (const path of workspacesWithTests()) await vitest(path.replaceAll("/", "-"), path, { env: database });
  await vitest("core-slow", "packages/core", { args: "--config vitest.slow.config.ts" });
  await vitest("core-math", "packages/core", { args: "--config vitest.math.config.ts" });
  // Built once and kept: beside the browsers it slowed their tests down until some ran out of time.
  await step("release-before", `node -e "import('./tests/e2e/release-before.ts').then((made) => made.releaseBefore())"`);
  await vitest("way-back", "apps/server", { args: "--config test/wayback/vitest.config.ts" });
  // Four files at a time, each in a browser of its own; the tests of one file still go one after another.
  await browser("browser-with-both-games", { args: "--workers=4", env: { CUP_E2E: "1", CLASSIC_E2E: "1", FIVES_E2E: "1", E2E_DATABASE_URL: address("domino_e2e") } });
  const leftOut = new Set(neverExecuted().flatMap((test) => /^tests\/e2e\/[^:]+/u.exec(test) ?? []));
  // One at a time: these measure how smoothly the themes move.
  if (leftOut.size > 0) await browser("browser-without-the-games", { args: [...leftOut].join(" "), env: { THEME_PERF: "1" } });
  await vitest("cup-load", "apps/server", { args: "test/load/cupLive.load.test.ts", env: { ...database, CUP_LIVE_LOAD_CLIENTS: "300" } });
  await vitest("social-load", "apps/server", { args: "test/load/social.load.test.ts", env: { ...database, SOCIAL_LOAD_PEOPLE: "300" } });
}

if (!existsSync(process.env.PW_CHROMIUM_PATH ?? chromium.executablePath())) {
  console.error("Playwright's browser is not installed: npx playwright install chromium (or name one in PW_CHROMIUM_PATH).");
  process.exit(1);
}
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
await step("build", "npm run build:server && npm run build --workspace tools/load-test");
if (failed.length === 0) {
  await withDatabases(["domino_test", "domino_e2e"], everything).catch((error) => {
    failed.push("database");
    console.log(error.message);
  });
}

const never = neverExecuted();
const reasonFor = (test) => Object.entries(NOT_HERE).find(([part]) => test.includes(part))?.[1];
for (const test of never) console.log(`never executed: ${test}${reasonFor(test) ? ` (${reasonFor(test)})` : ""}`);
const unexplained = never.filter((test) => reasonFor(test) === undefined);
console.log(`${executed.size - never.length} tests executed, ${never.length} not. Failed steps: ${failed.join(", ") || "none"}.`);
process.exitCode = failed.length > 0 || unexplained.length > 0 ? 1 : 0;
