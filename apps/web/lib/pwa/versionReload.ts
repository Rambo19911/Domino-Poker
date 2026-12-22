import { update } from "@domino-poker/shared";

import { readSessionStorage, writeSessionStorage } from "../safeStorage";
import { reloadGate, type ReloadGate } from "./reloadGate";

/**
 * Loads the page again for another version, once per version and tab: a web
 * server that still gives the old build must not make the page reload for ever.
 */
export interface ReloadDeps {
  readonly gate: ReloadGate;
  /** The version this page was built as. */
  readonly own: string | undefined;
  /** The version the page was last reloaded for. A browser that keeps nothing gets no reload: nothing would stop the next one. */
  readonly read: () => string | null;
  readonly write: (version: string) => void;
  /** Whether the web server is up, and gives that version if it can be told. */
  readonly served: (version: string) => Promise<boolean>;
  readonly reload: () => void;
}

export class VersionReload {
  private busy = false;

  constructor(private readonly deps: ReloadDeps) {}

  /** The server runs this version. Told as often as the server says it: what is already done or under way is not done again. */
  serverIs(version: string): void {
    if (version === this.deps.own) this.deps.gate.whenOpen(null);
    else this.want(version);
  }

  /** The page cannot go on as it is, for this reason: reloaded once for it. */
  want(reason: string): void {
    if (this.busy || this.deps.read() === reason) return;
    this.deps.gate.whenOpen(() => void this.attempt(reason));
  }

  /** Told of the update this page was reloaded for: this page is it. */
  cameFor(): string | null {
    return this.deps.own !== undefined && this.deps.read() === this.deps.own ? this.deps.own : null;
  }

  private async attempt(reason: string): Promise<void> {
    this.busy = true;
    const served = await this.deps.served(reason);
    this.busy = false;
    if (!served) return;
    if (!this.deps.gate.isOpen()) {
      this.want(reason);
      return;
    }
    this.deps.write(reason);
    if (this.deps.read() === reason) this.deps.reload();
  }
}

const RELOADED_FOR_KEY = "domino-poker-reloaded-for";
const ASK_TIMES = 15;
const ASK_EVERY_MS = 1_000;

/**
 * Waits for the web server to give the new build: it restarts beside the game
 * server, and a page reloaded a moment early would be a proxy's error, or the
 * old build again. `/sw.js` names its version; one that never names this one is
 * believed after a while, as long as it is there.
 */
export async function webServes(version: string): Promise<boolean> {
  let there = false;
  for (let asked = 0; asked < ASK_TIMES; asked += 1) {
    if (asked > 0) await new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS));
    const text = await workerText();
    there = text !== null;
    if (there && (!update.VERSION_PATTERN.test(version) || text!.includes(`-v${version}"`))) return true;
  }
  return there;
}

async function workerText(): Promise<string | null> {
  try {
    const response = await fetch("/sw.js", { cache: "no-store" });
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
}

/** This page's own. */
export const versionReload = new VersionReload({
  gate: reloadGate,
  own: process.env.NEXT_PUBLIC_APP_VERSION,
  read: () => readSessionStorage(RELOADED_FOR_KEY),
  write: (version) => writeSessionStorage(RELOADED_FOR_KEY, version),
  served: webServes,
  reload: () => window.location.reload()
});
