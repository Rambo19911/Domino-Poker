import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { TestProject } from "vitest/node";

import { liveCommit, releaseBefore, THIS_RELEASE } from "../../../../tests/e2e/release-before.js";
import type { Release } from "./server.js";

declare module "vitest" {
  interface ProvidedContext {
    readonly live: Release;
    readonly next: Release;
  }
}

/** Before the tests and outside of them: the first time the live release is built, and nothing else gets a turn for minutes. */
export default function setup({ provide }: TestProject): void {
  const directory = releaseBefore();
  const version = readFileSync(join(directory, "VERSION"), "utf8").trim();
  provide("live", { name: `release ${version} (${liveCommit().slice(0, 8)})`, directory });
  provide("next", { name: "this checkout", directory: THIS_RELEASE });
}
