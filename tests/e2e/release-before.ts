import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Imports nothing of the specs: `npm run test:all` runs it by itself, before the browsers
// start. Its build beside them took the time that their tests have.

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
