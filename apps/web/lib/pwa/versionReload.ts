import { update } from "@domino-poker/shared";

import { readSessionStorage, writeSessionStorage } from "../safeStorage";
import { reloadGate, type ReloadGate } from "./reloadGate";

/**
 * Loads the page again for another version, once per version and tab: a web
 * server that still gives the old build must not make the page reload for ever.
 * Every reason stays remembered, so no two of them can take turns either.
 */
export interface ReloadDeps {
  readonly gate: ReloadGate;
  /** The version this page was built as. */
  readonly own: string | undefined;
  /** What this tab was already reloaded for, the latest last. A browser that keeps nothing gets no reload: nothing would stop the next one. */
  readonly read: () => readonly string[];
  readonly write: (reasons: readonly string[]) => void;
  /** Whether the web server is up, and gives that version if the reason is one. */
  readonly served: (reason: string) => Promise<boolean>;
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
    if (this.busy || this.deps.read().includes(reason)) return;
    this.deps.gate.whenOpen(() => void this.attempt(reason));
  }

  /** Told of the update this page was reloaded for: this page is it. */
  cameFor(): string | null {
    return this.deps.own !== undefined && this.deps.read().at(-1) === this.deps.own ? this.deps.own : null;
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
    this.deps.write([...this.deps.read(), reason]);
    if (this.deps.read().includes(reason)) this.deps.reload();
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
  read: () => readSessionStorage(RELOADED_FOR_KEY)?.split(" ") ?? [],
  write: (reasons) => writeSessionStorage(RELOADED_FOR_KEY, reasons.join(" ")),
  served: webServes,
  reload: () => window.location.reload()
});
