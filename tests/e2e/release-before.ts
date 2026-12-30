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
 * The commit of the release that is live: the last that was committed as one, or the one that
 * LIVE_RELEASE names. After `deploy.sh --rollback` the last one is not the one that runs.
 */
export function liveCommit(): string {
  const named = process.env.LIVE_RELEASE;
  if (named) return ran("git", ["rev-parse", "--verify", `${named}^{commit}`], THIS_RELEASE);
  const commit = ran("git", ["log", "-1", "--format=%H", "--grep=^chore: release "], THIS_RELEASE);
  if (commit === "") throw new Error("no release in this checkout's history: it has to be a whole one, not a shallow clone");
  return commit;
}

/**
 * The release before this one, the one that is live: its directory, built as its site is without
 * All Fives. It has packages of its own: linked to this checkout's, it would be half this
 * release. Made once, in a few minutes, and kept with the system's temporary files.
 */
export function releaseBefore(): string {
  const commit = liveCommit();
  const directory = join(tmpdir(), `domino-release-before-${commit}`);
  const finished = join(directory, "built.txt");
  if (existsSync(finished)) return directory;
  const remove = (): void => rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  remove();
  mkdirSync(directory);
  console.error(`Building the live release (${commit.slice(0, 8)}) in ${directory}: once, a few minutes.`);
  // Ctrl+C ends the command under way. With this the process outlives it and removes what is half built.
  const outlive = (): void => undefined;
  process.on("SIGINT", outlive);
  try {
    build(commit, directory);
  } catch (error) {
    remove();
    throw error;
  } finally {
    process.off("SIGINT", outlive);
  }
  writeFileSync(finished, "");
  return directory;
}

function build(commit: string, directory: string): void {
  ran("git", ["archive", `--output=${join(directory, "release.tar")}`, commit], THIS_RELEASE);
  // By its bare name: a tar of Git for Windows takes "C:" for another computer.
  ran("tar", ["-xf", "release.tar"], directory);
  ran("npm", ["ci", "--no-audit", "--no-fund"], directory);
  const parts = ["packages/ai_bot/packages/engine", "packages/ai_bot/packages/ai", "packages/core", "packages/shared", "packages/analyst", "apps/server", "apps/web"];
  // An older release has fewer packages, and npm refuses a workspace it does not know.
  const known = parts.filter((part) => existsSync(join(directory, part, "package.json"))).map((part) => `--workspace=${part}`);
  ran("npm", ["run", "build", ...known], directory, { NODE_ENV: "production", NEXT_PUBLIC_CLASSIC_MODE: "on" });
}

/** What a command said, once it has done its work. None of this run's switches for the client reach it. */
function ran(command: string, args: readonly string[], cwd: string, more: NodeJS.ProcessEnv = {}): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== "NODE_ENV" && !name.startsWith("NEXT_PUBLIC_")));
  // On Windows npm is a script, which only a shell runs; its arguments here need no quotes.
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd, encoding: "utf8", shell: command === "npm" && process.platform === "win32", env: { ...env, ...more } });
  if (status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${error?.message ?? `${stdout}${stderr}`.slice(-2_000)}`);
  return stdout.trim();
}
