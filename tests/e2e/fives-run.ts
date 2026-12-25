import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { BrowserContext, Page } from "@playwright/test";

import { CLASSIC_RUN } from "./classic-run";
import { serverPort } from "./ports";

// All Fives' specs need a client built with it on (NEXT_PUBLIC_CLASSIC_FIVES=on) beside
// Classic Domino, whose module it is a game of: a run with `CLASSIC_E2E=1 FIVES_E2E=1`
// (playwright.config.ts).
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export const FIVES_RUN = CLASSIC_RUN && process.env.FIVES_E2E === "1";
export const FIVES_RUN_NOTE = "All Fives' specs need a client built with it on: run with CLASSIC_E2E=1 FIVES_E2E=1";
/** The server knows All Fives only with its Classic on, which needs PostgreSQL. */
export const FIVES_SERVER = FIVES_RUN && process.env.E2E_DATABASE_URL !== undefined;
export const FIVES_SERVER_NOTE = `${FIVES_RUN_NOTE}, and E2E_DATABASE_URL for the server's side`;

/** This checkout, as a release. */
export const THIS_RELEASE = fileURLToPath(new URL("../../", import.meta.url));

/**
 * The release before this one, the last that was committed as one: its directory, built as its
 * site is without All Fives. It has packages of its own: linked to this checkout's, it would be
 * half this release. Made once, in a few minutes, and kept with the system's temporary files.
 */
export function releaseBefore(): string {
  const commit = ran("git", ["log", "-1", "--format=%H", "--grep=^chore: release "], THIS_RELEASE);
  if (commit === "") throw new Error("no release in this checkout's history: it has to be a whole one, not a shallow clone");
  const directory = join(tmpdir(), `domino-release-before-${commit}`);
  const finished = join(directory, "built.txt");
  if (existsSync(finished)) return directory;
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory);
  ran("git", ["archive", `--output=${join(directory, "release.tar")}`, commit], THIS_RELEASE);
  // By its bare name: a tar of Git for Windows takes "C:" for another computer.
  ran("tar", ["-xf", "release.tar"], directory);
  ran("npm", ["ci", "--no-audit", "--no-fund"], directory);
  const parts = ["packages/core", "packages/shared", "apps/server", "apps/web"].map((part) => `--workspace=${part}`);
  ran("npm", ["run", "build", ...parts], directory, { NODE_ENV: "production", NEXT_PUBLIC_CLASSIC_MODE: "on" });
  writeFileSync(finished, "");
  return directory;
}

/** What a command said, once it has done its work. None of this run's switches for the client reach it. */
function ran(command: string, args: readonly string[], cwd: string, more: NodeJS.ProcessEnv = {}): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== "NODE_ENV" && !name.startsWith("NEXT_PUBLIC_")));
  // On Windows npm is a script, which only a shell runs; its arguments here need no quotes.
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd, encoding: "utf8", shell: command === "npm" && process.platform === "win32", env: { ...env, ...more } });
  if (status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${error?.message ?? `${stdout}${stderr}`.slice(-2_000)}`);
  return stdout.trim();
}

export interface Running {
  readonly port: number;
  /** Ends it at once, as a crash does: it settles nothing on its way. */
  kill(): Promise<void>;
}

/** The game server of a release with both games on, on a database that may have been another release's. */
export async function startServer(release: string, database: string, port?: number): Promise<Running> {
  const env = { DATABASE_URL: database, CLASSIC_MODE: "on", CLASSIC_FIVES: "on", TRUST_PROXY: "true", NODE_ENV: "development" };
  return started(["dist/index.js"], join(release, "apps/server"), (at) => ({ ...env, HTTP_PORT: String(at) }), "/health", port);
}

/** The web client of a release that is built. */
export async function startPage(release: string): Promise<Running> {
  const next = join(release, "node_modules/next/dist/bin/next");
  return started([next, "start", "-H", "127.0.0.1"], join(release, "apps/web"), (at) => ({ PORT: String(at), NODE_ENV: "production" }), "/", undefined);
}

async function started(args: readonly string[], cwd: string, env: (port: number) => NodeJS.ProcessEnv, path: string, wanted: number | undefined): Promise<Running> {
  const port = wanted ?? (await freePort());
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env(port) }, stdio: ["ignore", "ignore", "inherit"] });
  const kill = () => killed(child);
  try {
    await answering(child, `http://127.0.0.1:${port}${path}`);
  } catch (error) {
    await kill();
    throw error;
  }
  return { port, kill };
}

async function killed(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    child.once("exit", resolve);
    child.kill("SIGKILL");
  });
}

async function answering(child: ChildProcess, address: string): Promise<void> {
  for (let tried = 0; tried < 150 && child.exitCode === null; tried += 1) {
    const response = await fetch(address).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`nothing answers at ${address}`);
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Where a client built without an address looks for its game server. */
const BUILT_IN_PORT = 4000;

/** Sends what the pages ask of a game server, over HTTP and over the socket, to the one on this port. */
export async function serveFrom(context: BrowserContext, port: number): Promise<void> {
  const others = [serverPort, BUILT_IN_PORT].filter((one) => one !== port);
  await context.route(
    (url) => others.includes(Number(url.port)),
    (route) => {
      const url = new URL(route.request().url());
      url.port = String(port);
      return route.continue({ url: url.href });
    }
  );
  await context.addInitScript(
    ([from, to]) => {
      const elsewhere = new RegExp(`:(${from.join("|")})/`);
      window.WebSocket = class extends WebSocket {
        constructor(address: string | URL, protocols?: string | string[]) {
          super(String(address).replace(elsewhere, `:${to}/`), protocols);
        }
      };
    },
    [others, port] as const
  );
}

/** Plays the first tile that fits, at the first place offered, when it is this page's turn. */
export async function playIfMyTurn(page: Page): Promise<void> {
  const place = page.getByRole("button", { name: /^Place here/ }).first();
  const tile = page.locator(".classicHand button:not([disabled])").first();
  for (const next of [place, tile]) {
    if (!(await next.isVisible())) continue;
    await next.click({ timeout: 2_000 }).catch(() => undefined);
    return;
  }
}
