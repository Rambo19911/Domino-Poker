/**
 * Release notes on the developer's PC. Run by Node 24 as it is, without a build:
 *
 *   node scripts/release-notes.ts check [--no-notes]
 *   node scripts/release-notes.ts fold <version>
 *
 * `check`: every note and every release file parses. Then the commits since the
 * last `chore: release` (or `chore: bump version`) commit: if one of them is a
 * `feat:` or `fix:` that ships something and `changes/unreleased/` is empty, it
 * stops and lists them. A commit ships something when it changes a file under
 * `apps/` or `packages/` that is no test and no document, so a `feat(deploy)`
 * that only touches scripts asks no note, and no list of scopes is kept.
 * `--no-notes` skips the commits, never the parsing.
 *
 * `fold <version>`: puts the notes into `release-notes/<version>.md` and
 * `release-notes/internal/<version>.md` in the order of their file names, then
 * deletes them. Run again for the same version it ends in the same state.
 *
 * Exit code 0, or 1 with the reason on stderr. The format: changes/README.md.
 * Tests: apps/server/test/releaseNotes/releaseNotesScript.test.ts.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";

import type { ChangeNote, ChangeNoteAudience } from "../packages/shared/src/update/releaseNotes.ts";

// The shared package's sources import each other as `./x.js`, the name after its build. Here they are not built.
registerHooks({
  resolve: (specifier, context, nextResolve) =>
    nextResolve(context.parentURL?.includes("/packages/shared/src/") ? specifier.replace(/^(\..*)\.js$/u, "$1.ts") : specifier, context)
});
const { foldRelease, parseChangeNote, parseReleaseFile, ReleaseNotesError, VERSION_PATTERN, writeReleaseFile } = await import(
  "../packages/shared/src/update/index.ts"
);

const USAGE = "Usage: node scripts/release-notes.ts check [--no-notes] | fold <version>";
const UNRELEASED = "changes/unreleased";
const RELEASES: Record<ChangeNoteAudience, string> = { players: "release-notes", internal: "release-notes/internal" };

/** Something the person who runs the script has to put right: its message is all they need. */
class Stop extends Error {}

const root = git(process.cwd(), "rev-parse", "--show-toplevel").trim();

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/** The files of a folder of the repository, by name; none if the folder is not there. Hidden files are nobody's notes. */
function filesIn(folder: string): string[] {
  const path = join(root, folder);
  const entries = existsSync(path) ? readdirSync(path, { withFileTypes: true }) : [];
  return entries.filter((entry) => entry.isFile() && !entry.name.startsWith(".")).map((entry) => `${folder}/${entry.name}`).sort();
}

const readText = (path: string): string => readFileSync(join(root, path), "utf8");

/** Reads every file, so that all that is wrong is named at once. */
function parseAll<T>(paths: readonly string[], parse: (text: string, path: string) => T): T[] {
  const problems: string[] = [];
  const parsed = paths.flatMap((path) => {
    try {
      if (!path.endsWith(".md")) stop(`${path}: only .md files are read here`);
      return [parse(readText(path), path)];
    } catch (error) {
      if (!(error instanceof ReleaseNotesError || error instanceof Stop)) throw error;
      problems.push(error.message);
      return [];
    }
  });
  if (problems.length > 0) stop(problems.join("\n"));
  return parsed;
}

function stop(message: string): never {
  throw new Stop(message);
}

const readUnreleased = (): ChangeNote[] => parseAll(filesIn(UNRELEASED), parseChangeNote);

const ships = (path: string): boolean => /^(apps|packages)\//u.test(path) && !/\/tests?\/|\.(test|spec)\.\w+$|\.md$/u.test(path);

/** The `feat:` and `fix:` commits since the last release that ship something, newest first. */
function commitsToTell(): string[] {
  const history = git(root, "log", "--format=%H %s").split("\n");
  const release = history.find((line) => /^\w+ chore: (release|bump version)\b/u.test(line))?.split(" ")[0];
  const range = release === undefined ? "HEAD" : `${release}..HEAD`;
  return git(root, "log", "--name-only", "--format=%x00%h %s", range)
    .split("\0")
    .slice(1)
    .map((commit) => commit.split("\n"))
    .filter(([title = "", ...paths]) => /^\w+ (feat|fix)(\([^)]*\))?!?:/u.test(title) && paths.some(ships))
    .map(([title = ""]) => title);
}

function check(noNotes: boolean): void {
  const notes = readUnreleased();
  parseAll([...filesIn(RELEASES.players), ...filesIn(RELEASES.internal)], parseReleaseFile);
  const untold = noNotes || notes.length > 0 ? [] : commitsToTell();
  if (untold.length > 0) {
    stop(
      `${UNRELEASED}/ is empty, but these commits change what players get:\n` +
        `${untold.map((commit) => `  ${commit}`).join("\n")}\n` +
        "Add a note (changes/README.md says how), or pass --no-notes if there is nothing to tell."
    );
  }
  console.log(`Release notes are in order: ${notes.length} unreleased.`);
}

function fold(version: string): void {
  const built = new Date().toISOString().slice(0, 10);
  const notes = readUnreleased();
  const releases = (["players", "internal"] as const).map((audience) => {
    const path = `${RELEASES[audience]}/${version}.md`;
    const earlier = existsSync(join(root, path)) ? parseReleaseFile(readText(path), path) : undefined;
    const release = foldRelease({ version, built }, notes.filter((note) => note.audience === audience), earlier);
    return { path, text: writeReleaseFile(release) };
  });
  // Both files are whole before a note goes: cut short anywhere, a second run finishes the work.
  for (const { path, text } of releases) writeWhole(path, text);
  for (const path of filesIn(UNRELEASED)) rmSync(join(root, path));
  console.log(`Folded ${notes.length} notes into ${releases[0]!.path}.`);
}

function writeWhole(path: string, text: string): void {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(`${target}.tmp`, text);
  renameSync(`${target}.tmp`, target);
}

function run([command, argument, ...rest]: readonly string[]): void {
  if (command === "check" && rest.length === 0 && (argument === undefined || argument === "--no-notes")) {
    check(argument !== undefined);
  } else if (command === "fold" && rest.length === 0 && VERSION_PATTERN.test(argument ?? "")) {
    fold(argument!);
  } else {
    stop(`${USAGE}\nA version is two numbers, like 8.4.`);
  }
}

try {
  run(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof Stop || error instanceof ReleaseNotesError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
