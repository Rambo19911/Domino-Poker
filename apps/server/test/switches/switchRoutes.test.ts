import type { AddressInfo } from "node:net";

import { SWITCH_KEYS, SWITCHES } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAdminHandler, type AdminRoutesOptions } from "../../src/admin/adminRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { PuzzleStore } from "../../src/storage/PuzzleStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { SwitchStore } from "../../src/storage/SwitchStore.js";
import { createSwitchesHandler } from "../../src/switches/switchRoutes.js";
import { SwitchService } from "../../src/switches/SwitchService.js";
import { somePuzzle } from "../puzzles/somePuzzle.js";

/** The switches over HTTP: what every page asks, and what the admin reads and turns. */

const ORIGIN = "http://localhost:3000";
const NOW = 1_800_000_000_000;
const ADMIN = { cookie: "admin_session=the-admin; admin_csrf=token", "x-csrf-token": "token" };

let storage: SqliteStorage;
let service: SwitchService;
let server: ReturnType<typeof createHealthHttpServer>;
/** The paths the handler left to the ones after it. */
let passedOn: (string | undefined)[];

beforeEach(async () => {
  storage = new SqliteStorage({ filename: ":memory:" });
  service = new SwitchService({ store: new SwitchStore(storage), clock: () => NOW, log: () => undefined });
  await service.start();
  passedOn = [];
  const routes = { webOrigins: [ORIGIN], clock: () => NOW, dev: false, trustProxy: true };
  const adminAuth = { resolveSession: async (token: string) => (token === "the-admin" ? { ip: "10.0.0.9" } : undefined), prolongSession: async () => false };
  server = createHealthHttpServer({
    apiHandlers: [
      createSwitchesHandler({ ...routes, off: () => service.off() }),
      // Only what these paths need: the rest of the panel has tests of its own.
      createAdminHandler({ ...routes, adminAuth, switches: { service, busy: () => ({ connections: 7, queue: 0, load: 0.25 }), puzzles: new PuzzleStore(storage) } } as unknown as AdminRoutesOptions),
      async (request) => (passedOn.push(request.url), false)
    ]
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await service.stop();
  await storage.close();
});

const ask = (path: string, init: RequestInit = {}): Promise<Response> =>
  fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { ...init, headers: { origin: ORIGIN, "x-forwarded-for": "10.0.0.1", ...init.headers } });
const turn = (body: unknown, headers: Record<string, string> = ADMIN): Promise<Response> =>
  ask("/admin/switches", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
const answerOf = async (response: Response): Promise<unknown> => [response.status, await response.json()];
const audited = () => storage.listAdminAudit(50, 0);

describe("GET /switches", () => {
  it("tells anybody what is off, for the web origin, never cached", async () => {
    expect(await answerOf(await ask("/switches"))).toEqual([200, { off: [] }]);
    await service.set("social", false, "Too many connections", {});

    const answer = await ask("/switches");

    expect(answer.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(await answerOf(answer)).toEqual([200, { off: ["social"] }]);
  });

  it("takes no other method, and leaves other paths to others", async () => {
    const answers = [await ask("/switches", { method: "OPTIONS" }), await ask("/switches", { method: "POST" }), await ask("/switches/social")];
    expect(answers.map(({ status }) => status)).toEqual([204, 404, 404]);
    expect(passedOn).toEqual(["/switches/social"]);
  });

  it("lets a crowd behind one address load its pages, and stops a flood without stopping others", async () => {
    const statuses: number[] = [];
    for (let n = 0; n < 601; n += 1) statuses.push((await ask("/switches")).status);
    expect(new Set(statuses.slice(0, 600))).toEqual(new Set([200]));
    expect(statuses[600]).toBe(429);
    expect((await ask("/switches", { headers: { "x-forwarded-for": "10.0.0.2" } })).status).toBe(200);
  });
});

describe("/admin/switches", () => {
  const state = (social: object) => ({
    switches: SWITCH_KEYS.map((key) => ({ key, whenOff: SWITCHES[key], on: true, lastChange: null, ...(key === "social" && social) })),
    connections: 7,
    queue: 0,
    load: 0.25,
    puzzleStock: { until: null, daysLeft: 0 }
  });

  it("shows every switch and how busy the server is", async () => {
    // Reading changes nothing, so it needs no CSRF token.
    expect(await answerOf(await ask("/admin/switches", { headers: { cookie: ADMIN.cookie } }))).toEqual([200, state({ on: true, lastChange: null })]);
  });

  it("says until which day there are new puzzles", async () => {
    // NOW is 15 January 2027.
    await new PuzzleStore(storage).add([1, 2, 3, 4, 5, 6, 7].map((n) => ({ puzzle: somePuzzle(n), practice: false })), 1, NOW);
    const answer = await ask("/admin/switches", { headers: { cookie: ADMIN.cookie } });
    expect(await answer.json()).toMatchObject({ puzzleStock: { until: "20270116", daysLeft: 1 } });
  });

  it("turns a switch and answers with the new state; the audit log has who, what and why", async () => {
    const lastChange = { reason: "Too many connections", changedBy: "admin", changedAt: NOW };
    expect(await answerOf(await turn({ key: "social", on: false, reason: "  Too many connections " }))).toEqual([200, state({ on: false, lastChange })]);
    expect(service.isOn("social")).toBe(false);
    expect(await audited()).toMatchObject([
      {
        action: "switch.off",
        targetType: "switch",
        targetId: "social",
        summary: "Switched social off: Too many connections",
        diff: { on: false, reason: "Too many connections" },
        ip: "10.0.0.9",
        createdAt: NOW
      }
    ]);
  });

  it.each([
    ["without a reason", { key: "social", on: false }],
    ["with a reason of spaces", { key: "social", on: false, reason: "      " }],
    ["with a reason of two letters", { key: "social", on: false, reason: "no" }],
    ["with a reason of 301 letters", { key: "social", on: false, reason: "a".repeat(301) }],
    ["with a key nobody knows", { key: "toString", on: false, reason: "Too many connections" }],
    ["without the new state", { key: "social", reason: "Too many connections" }],
    ["with a field nobody knows", { key: "social", on: false, reason: "Too many connections", until: 5 }],
    ["that is not JSON", "off"]
  ])("a change %s is refused, and nothing changes", async (_what, body) => {
    expect(await answerOf(await turn(body))).toEqual([400, { error: "invalid_input" }]);
    expect(service.view().map(({ lastChange }) => lastChange)).toEqual(SWITCH_KEYS.map(() => null));
    expect(await audited()).toEqual([]);
  });

  it("a reason may have from 3 to 300 letters", async () => {
    for (const reason of ["abc", "a".repeat(300)]) {
      expect((await turn({ key: "social", on: false, reason })).status).toBe(200);
    }
    expect(await audited()).toHaveLength(2);
  });

  it("is for a signed-in admin alone, and a change needs the CSRF token", async () => {
    const change = { key: "social", on: false, reason: "Too many connections" };
    expect(await answerOf(await ask("/admin/switches"))).toEqual([401, { error: "unauthorized" }]);
    expect(await answerOf(await turn(change, { cookie: "admin_session=somebody" }))).toEqual([401, { error: "unauthorized" }]);
    expect(await answerOf(await turn(change, { cookie: ADMIN.cookie }))).toEqual([403, { error: "csrf_failed" }]);
    expect((await ask("/admin/switches", { method: "DELETE", headers: ADMIN })).status).toBe(404);
    expect((await ask("/admin/switches/social", { headers: ADMIN })).status).toBe(404);
    expect(service.isOn("social")).toBe(true);
    expect(await audited()).toEqual([]);
  });
});
