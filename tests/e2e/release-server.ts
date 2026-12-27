import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { BrowserContext } from "@playwright/test";
import { update } from "@domino-poker/shared";

import { newcomer } from "./newcomer";
import { serverPort } from "./ports";

// The real game server, run from a release directory of its own as on the VPS: the built
// server, a VERSION and a release-notes/ that are only the test's, and a database that
// outlives a restart. The repository's own release-notes/ is never touched. Needs
// `apps/server/dist`, as every run of the specs does.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

const REPO = fileURLToPath(new URL("../../", import.meta.url));

export type Notes = Partial<update.ReleaseSections>;

export interface ReleaseServer {
  readonly origin: string;
  /** Puts the notes of these versions in the release, stops the server, and starts it as this version. */
  become(version: string, notes: Readonly<Record<string, Notes>>): Promise<void>;
  /** Sends what the page asks of the specs' game server to this one instead. */
  serve(context: BrowserContext): Promise<void>;
  /** A new account's token. */
  register(username: string): Promise<string>;
  stop(): Promise<void>;
}

export async function startRelease(): Promise<ReleaseServer> {
  const dir = mkdtempSync(join(tmpdir(), "domino-release-"));
  mkdirSync(join(dir, "release-notes"));
  mkdirSync(join(dir, "apps/server"), { recursive: true });
  cpSync(join(REPO, "apps/server/dist"), join(dir, "apps/server/dist"), { recursive: true });
  cpSync(join(REPO, "apps/server/package.json"), join(dir, "apps/server/package.json"));
  symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"), "junction");
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  let running: ChildProcess | null = null;

  const halt = async (): Promise<void> => {
    const child = running;
    running = null;
    if (child === null || child.exitCode !== null) return;
    await new Promise((resolve) => {
      child.once("exit", resolve);
      child.kill();
    });
  };

  return {
    origin,
    async become(version, notes) {
      await halt();
      writeFileSync(join(dir, "VERSION"), `${version}\n`);
      for (const [of, sections] of Object.entries(notes)) {
        const file = { version: of, built: "2026-12-01", sections: { new: [], fixes: [], changes: [], ...sections } };
        writeFileSync(join(dir, "release-notes", `${of}.md`), update.writeReleaseFile(file));
      }
      running = spawn(process.execPath, ["dist/index.js"], {
        cwd: join(dir, "apps/server"),
        env: { ...process.env, HTTP_PORT: String(port), DATABASE_URL: join(dir, "game.sqlite"), NODE_ENV: "development", TRANSLATE_ENABLED: "off", TRUST_PROXY: "true" },
        stdio: ["ignore", "ignore", "inherit"]
      });
      await answering(origin);
    },
    async serve(context) {
      await context.route(
        (url) => Number(url.port) === serverPort,
        (route) => {
          const url = new URL(route.request().url());
          url.port = String(port);
          return route.continue({ url: url.href });
        }
      );
    },
    async register(username) {
      const response = await fetch(`${origin}/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json", ...newcomer() },
        body: JSON.stringify({ username, password: "local-test-only-1", email: `${username}@example.test` })
      });
      if (!response.ok) throw new Error(`no account: ${response.status} ${await response.text()}`);
      return ((await response.json()) as { token: string }).token;
    },
    async stop() {
      await halt();
      // The link goes first and alone: what it leads to is the repository's.
      rmSync(join(dir, "node_modules"), { recursive: false, force: true });
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  };
}

async function answering(origin: string): Promise<void> {
  for (let tried = 0; tried < 100; tried += 1) {
    const response = await fetch(`${origin}/health`).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`the release's server does not answer at ${origin}`);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}
