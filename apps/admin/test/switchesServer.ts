import { vi } from "vitest";

// Not from the package: the panel is also built, with its tests, where that is not built.
import { SWITCHES } from "../../../packages/shared/src/switches";
import type { GameSwitch, SwitchesView } from "../lib/api";

/**
 * What becomes of a request. `lost`: the server never had it. `done but not told`: it had, and its answer is lost on the
 * way back. `late`: its answer comes when the test lets it.
 */
type Fate = "answered" | "late" | "lost" | "done but not told" | "signed out" | "refused";

const NOW = Date.UTC(2026, 11, 28, 10, 0, 0);

/** The server as far as `/admin/switches` goes, in the place of the browser's `fetch`. */
export class SwitchesServer {
  switches: readonly GameSwitch[] = Object.entries(SWITCHES).map(([key, whenOff]) => ({ key, whenOff, on: true, lastChange: null }));
  busy = { connections: 12, queue: 3, load: 0.374 };
  puzzleStock: SwitchesView["puzzleStock"] = { until: "20271231", daysLeft: 368 };
  /** What the panel has sent to be done, in its order. */
  readonly sent: { readonly key: string; readonly on: boolean; readonly reason: string }[] = [];
  /** Of the next requests; those after them are answered. */
  fates: { GET: Fate[]; POST: Fate[] } = { GET: [], POST: [] };
  asked = 0;
  private seconds = 0;
  private held: (() => void)[] = [];

  static stub(): SwitchesServer {
    const server = new SwitchesServer();
    vi.stubGlobal("fetch", async (url: string, { method = "GET", body }: RequestInit) => {
      if (!url.endsWith("/admin/switches")) throw new Error(`not a question to the switches: ${url}`);
      return server.answer(method as "GET" | "POST", body as string | undefined);
    });
    return server;
  }

  /** Somebody switches: this panel, or another one. */
  turn(key: string, on: boolean, reason: string): void {
    const lastChange = { reason, changedBy: "admin", changedAt: NOW + (this.seconds += 1) * 1_000 };
    this.switches = this.switches.map((one) => (one.key === key ? { ...one, on, lastChange } : one));
  }

  /** The late answers come, with what was true when they were asked for. */
  release(): void {
    for (const come of this.held.splice(0)) come();
  }

  /** A part this panel was not written for. */
  add(part: GameSwitch): void {
    this.switches = [...this.switches, part];
  }

  private async answer(method: "GET" | "POST", body: string | undefined): Promise<Response> {
    const fate = this.fates[method].shift() ?? "answered";
    if (method === "GET") this.asked += 1;
    if (fate === "signed out") return Response.json({ error: "unauthorized" }, { status: 401 });
    if (fate === "refused") return Response.json({ error: "csrf_failed" }, { status: 403 });
    if (fate === "lost") throw new TypeError("Failed to fetch");
    if (method === "POST") {
      const change = JSON.parse(body!) as (typeof this.sent)[number];
      this.sent.push(change);
      this.turn(change.key, change.on, change.reason);
    }
    if (fate === "done but not told") throw new TypeError("Failed to fetch");
    const response = Response.json({ switches: this.switches, ...this.busy, puzzleStock: this.puzzleStock });
    if (fate === "late") await new Promise<void>((come) => this.held.push(come));
    return response;
  }
}
