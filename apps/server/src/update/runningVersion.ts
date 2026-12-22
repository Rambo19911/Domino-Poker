import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { update } from "@domino-poker/shared";

/** What a server without a usable VERSION calls itself: a real version, and no release's. */
const UNKNOWN = "0.0";

/**
 * The version this server runs: the VERSION file of the release this module is in,
 * looked for upwards from the module. Not from the working directory, which on the
 * server is the link that a switch moves to the next release.
 */
export function runningVersion(log: (line: string) => void, module: string = import.meta.url): string {
  const path = fileAbove(dirname(fileURLToPath(module)), "VERSION");
  const version = update.versionSchema.safeParse(path === undefined ? undefined : readFileSync(path, "utf8").trim());
  if (version.success) {
    return version.data;
  }
  log(`[update] no usable VERSION file (${path ?? "none found"}); this server calls itself ${UNKNOWN}`);
  return UNKNOWN;
}

function fileAbove(dir: string, name: string): string | undefined {
  const path = join(dir, name);
  if (existsSync(path)) {
    return path;
  }
  const parent = dirname(dir);
  return parent === dir ? undefined : fileAbove(parent, name);
}
