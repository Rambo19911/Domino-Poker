import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { update } from "@domino-poker/shared";

type Log = (line: string) => void;

/** The version in the release's `VERSION` file; `undefined`, and a line in the log, if it is not one. */
export function readReleaseVersion(releaseDir: string, log: Log): string | undefined {
  return orLog(() => update.versionSchema.parse(readFileSync(join(releaseDir, "VERSION"), "utf8").trim()), "VERSION could not be read", log);
}

/** Where `scripts/release-notes.ts` puts the notes of a release for each audience. */
const FOLDERS: Record<update.ChangeNoteAudience, string> = { players: "release-notes", internal: "release-notes/internal" };

/** The release's notes for one audience. A broken file is logged and left out: it never stops the server. */
export function readReleaseFiles(releaseDir: string, audience: update.ChangeNoteAudience, log: Log): readonly update.ReleaseFile[] {
  const folder = FOLDERS[audience];
  const dir = join(releaseDir, folder);
  if (!existsSync(dir)) {
    return [];
  }
  const names = orLog(() => readdirSync(dir), `${folder}/ could not be read`, log) ?? [];
  return names
    .filter((name) => name.endsWith(".md"))
    .flatMap((name) => {
      const path = `${folder}/${name}`;
      return orLog(() => [update.parseReleaseFile(readFileSync(join(dir, name), "utf8"), path)], "a file is left out", log) ?? [];
    })
    .filter((file) => update.VERSION_PATTERN.test(file.version));
}

function orLog<T>(read: () => T, problem: string, log: Log): T | undefined {
  try {
    return read();
  } catch (error) {
    log(`[release-notes] ${problem}: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}
