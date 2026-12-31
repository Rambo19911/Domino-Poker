import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFriendHandler } from "../../src/friends/friendRoutes.js";
import { createHealthHttpServer, type ApiHandler } from "../../src/httpServer.js";
import { createLeagueHandler } from "../../src/league/leagueRoutes.js";
import { createLetterHandler } from "../../src/letters/letterRoutes.js";
import { createParcelHandler } from "../../src/parcels/parcelRoutes.js";
import { createPuzzleHandler } from "../../src/puzzles/puzzleRoutes.js";
import { createTeamHandler } from "../../src/teams/teamRoutes.js";

/**
 * What a page meets at `/friends`, `/parcels`, `/teams`, `/letters`, `/daily/puzzles` and `/league` before any of them answers:
 * who is refused, in which order and in which words, and what is said when something breaks. What they answer, their own tests prove.
 */

const ORIGIN = "http://localhost:3000";
const DEV_ORIGIN = "http://localhost:5173";
const HOUR = 3_600_000;
const SECRET = "Failing row contains (id of ann, My secret)";
const NOBODY = "0123456789abcdef0123456789abcdef";

const auth = { resolveToken: vi.fn() };
/** Every deed of every service. */
const deed = vi.fn();
const service = new Proxy({}, { get: () => deed });
let now: number;
let isOn: boolean;

/** All that any of the six takes; each reads its own. */
const optionsWith = (dev: boolean) =>
  ({ auth, service, pages: service, chat: service, lines: service, translation: service, accounts: service, isOn: () => isOn, webOrigins: [ORIGIN], clock: () => now, dev, trustProxy: false }) as never;

interface Routes {
  readonly create: (options: never) => ApiHandler;
  /** How the log names them. */
  readonly name: string;
  readonly root: string;
  /** Whether the bare root is theirs too. */
  readonly hasRoot: boolean;
  readonly hasSwitch: boolean;
  readonly read: string;
  readonly post: string;
  readonly body: object;
  /** How often one account may `post` in `window`. */
  readonly limit: number;
  readonly window: number;
  readonly tooLarge: readonly [status: number, body: object];
}
const NOT_READ = [400, { error: "invalid_input" }] as const;
const SIX: readonly Routes[] = [
  { create: createFriendHandler, name: "friends", root: "/friends", hasRoot: true, hasSwitch: false, read: "/friends", post: "/friends/ask", body: { player: NOBODY }, limit: 10, window: HOUR / 60, tooLarge: [413, { error: "too_large" }] },
  { create: createParcelHandler, name: "parcels", root: "/parcels", hasRoot: true, hasSwitch: false, read: "/parcels", post: "/parcels/open", body: { ref: "x" }, limit: 1_200, window: HOUR, tooLarge: NOT_READ },
  { create: createTeamHandler, name: "teams", root: "/teams", hasRoot: false, hasSwitch: true, read: "/teams/mine", post: "/teams/apply", body: { teamId: "t" }, limit: 20, window: HOUR, tooLarge: NOT_READ },
  { create: createLetterHandler, name: "letters", root: "/letters", hasRoot: true, hasSwitch: true, read: "/letters", post: "/letters/settings", body: { from: "friends" }, limit: 60, window: HOUR, tooLarge: NOT_READ },
  { create: createPuzzleHandler, name: "puzzles", root: "/daily/puzzles", hasRoot: true, hasSwitch: true, read: "/daily/puzzles", post: "/daily/puzzles/answer", body: { day: "20270130", nth: 1, choice: 0 }, limit: 1_200, window: HOUR, tooLarge: NOT_READ },
  { create: createLeagueHandler, name: "league", root: "/league", hasRoot: false, hasSwitch: false, read: "/league/me", post: "/league/seen", body: { week: "20270104" }, limit: 1_200, window: HOUR, tooLarge: NOT_READ }
];

describe.each(SIX)("$root", ({ create, name, root, hasRoot, hasSwitch, read, post, body, limit, window, tooLarge }) => {
  let server: ReturnType<typeof createHealthHttpServer>;
  let logged: ReturnType<typeof vi.spyOn>;
  /** What the handler wrote, also when nobody could read it any more. */
  let written: unknown[];
  let passedOn: (string | undefined)[];

  async function serve(dev = false): Promise<void> {
    const handler = create(optionsWith(dev));
    server = createHealthHttpServer({
      apiHandlers: [
        (request, response) => {
          const end = vi.spyOn(response, "end");
          return handler(request, response).finally(() => {
            for (const [text] of end.mock.calls as unknown[][]) written.push([response.statusCode, typeof text === "string" ? JSON.parse(text) : text]);
          });
        },
        async ({ url }) => (passedOn.push(url), false)
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  }
  const close = () => new Promise((resolve) => server.close(resolve));

  beforeEach(async () => {
    [now, isOn, written, passedOn] = [1_800_000_000_000, true, [], []];
    auth.resolveToken.mockReset().mockImplementation(async (token: string) => (token === "stale" ? undefined : { id: `id of ${token}`, publicKey: NOBODY, username: token, avatar: "a1", avatarVersion: 1 }));
    deed.mockReset().mockResolvedValue("gone");
    logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await serve();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    server.closeAllConnections();
    await close();
  });

  const send = (method: string, path: string, { who = "ann" as string | null, sent = undefined as string | undefined, origin = ORIGIN } = {}): Promise<Response> =>
    fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method,
      headers: { origin, ...(who === null ? {} : { authorization: `Bearer ${who}` }) },
      ...(sent === undefined ? {} : { body: sent })
    });
  const ask = async (...asked: Parameters<typeof send>): Promise<unknown> => {
    const response = await send(...asked);
    return [response.status, await response.json()];
  };
  const refused = (status: number, error: string) => [status, { error }];

  it("says first that a path is not there, then that it is switched off, then who may not, then how often, and last what it can not read", async () => {
    const unread = { sent: "{" };
    for (let nr = 0; nr < limit; nr += 1) if ((await send("POST", post, unread)).status !== 400) throw new Error(`refused after ${nr}`);
    isOn = false;
    for (const who of [null, "ann"]) {
      expect(await ask("POST", `${root}/nowhere`, { who, ...unread })).toEqual(refused(404, "not_found"));
      expect(await ask("PUT", post, { who, ...unread })).toEqual(refused(404, "not_found"));
    }
    if (hasSwitch) for (const who of [null, "ann"]) expect(await ask("POST", post, { who, ...unread })).toEqual(refused(503, "switched_off"));
    isOn = true;
    for (const who of [null, "stale", ""]) expect(await ask("POST", post, { who, ...unread })).toEqual(refused(401, "unauthorized"));
    // What could not be read was counted, and one account takes nothing from another.
    expect(await ask("POST", post, unread)).toEqual(refused(429, "rate_limited"));
    expect(await ask("POST", post, { who: "ben", ...unread })).toEqual(refused(400, "invalid_input"));
    now += window - 1;
    const late = await send("POST", post, unread);
    expect([late.status, late.headers.get("retry-after")]).toEqual([429, null]);
    now += 1;
    expect(await ask("POST", post, unread)).toEqual(refused(400, "invalid_input"));
    expect(deed).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });

  it("takes nothing that is no body for this path, and cuts the line of who sends too much", async () => {
    for (const sent of [undefined, "", "{", "null", "[]", "{}", JSON.stringify({ ...body, more: 1 })]) expect(await ask("POST", post, { sent }), String(sent)).toEqual(NOT_READ);
    written = [];
    await expect(send("POST", post, { sent: JSON.stringify({ ...body, more: "x".repeat(5_000) }) })).rejects.toThrow();
    await expect.poll(() => written).toEqual([tooLarge]);
    expect(deed).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
    // As large as a body may be: it is read, and asked of the service.
    const text = JSON.stringify(body);
    await send("POST", post, { sent: text + " ".repeat(4_096 - text.length) });
    expect(deed).toHaveBeenCalled();
  });

  it("lets a page of the game read every answer, a page from elsewhere none, and keeps none", async () => {
    const cors = (response: Response) => ["allow-origin", "allow-methods", "allow-headers", "max-age"].map((field) => response.headers.get(`access-control-${field}`));
    const allowed = (origin: string) => [origin, "GET, POST, PUT, PATCH, OPTIONS", "content-type, authorization", "86400"];
    const none = [null, null, null, null];
    for (const response of [await send("GET", `${root}/nowhere`), await send("GET", read, { who: null })]) {
      expect(cors(response)).toEqual(allowed(ORIGIN));
      expect(["vary", "content-type", "cache-control"].map((field) => response.headers.get(field))).toEqual(["Origin", "application/json; charset=utf-8", "no-store"]);
    }
    for (const origin of ["https://elsewhere.example", DEV_ORIGIN]) expect(cors(await send("GET", read, { who: null, origin }))).toEqual(none);

    isOn = false;
    for (const path of [post, `${root}/nowhere`]) {
      const preflight = await send("OPTIONS", path, { who: null });
      expect([preflight.status, cors(preflight), preflight.headers.get("content-type"), await preflight.text()]).toEqual([204, allowed(ORIGIN), null, ""]);
      expect((await send("OPTIONS", path, { who: null, origin: "https://elsewhere.example" })).status).toBe(204);
    }
    expect([auth.resolveToken.mock.calls, passedOn]).toEqual([[], []]);

    await close();
    await serve(true);
    expect(cors(await send("GET", read, { who: null, origin: DEV_ORIGIN }))).toEqual(allowed(DEV_ORIGIN));
  });

  it("leaves a path that only begins alike to others, untouched", async () => {
    const others = [`${root}more`, `${root}more/x`, `/x${root}/x`, ...(hasRoot ? [] : [root])];
    for (const path of others) {
      const response = await send("OPTIONS", path);
      expect([response.status, response.headers.get("access-control-allow-origin"), await response.json()]).toEqual([404, null, { error: "Not found" }]);
    }
    expect(passedOn).toEqual(others);
    expect((await send("OPTIONS", hasRoot ? `${root}?a=1` : `${root}/`)).status).toBe(204);
  });

  it("when something breaks tells the page nothing of it, and the log only what kind it was", async () => {
    const broken = Object.assign(new Error(SECRET), { code: "23505", detail: SECRET });
    const inTheLog = () => logged.mock.calls.splice(0);
    deed.mockRejectedValue(broken);
    for (const answer of [await ask("GET", read), await ask("POST", post, { sent: JSON.stringify(body) })]) expect(answer).toEqual(refused(500, "internal_error"));
    expect(inTheLog()).toEqual(Array(2).fill([`[${name}] route failed: Error 23505`]));

    deed.mockRejectedValue(SECRET);
    expect(await ask("GET", read)).toEqual(refused(500, "internal_error"));
    auth.resolveToken.mockRejectedValue(new TypeError(SECRET));
    expect(await ask("GET", read)).toEqual(refused(500, "internal_error"));
    expect(inTheLog()).toEqual([[`[${name}] route failed: unknown`], [`[${name}] route failed: TypeError`]]);
  });

  // The puzzles and the league let nothing through that their schemas do not name.
  it.skipIf(name === "puzzles" || name === "league")("an answer that breaks off while it is written is not begun a second time", async () => {
    deed.mockResolvedValue({ amount: 1n });
    const page = new AbortController();
    const left = expect(fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${read}`, { headers: { authorization: "Bearer ann" }, signal: page.signal })).rejects.toThrow();
    await expect.poll(() => logged.mock.calls).toEqual([[`[${name}] route failed: TypeError`]]);
    page.abort();
    await left;
  });
});
