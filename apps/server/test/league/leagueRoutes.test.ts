import type { AddressInfo } from "node:net";

import type { league } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createHealthHttpServer } from "../../src/httpServer.js";
import { createLeagueHandler, type LeagueRoutesOptions } from "../../src/league/leagueRoutes.js";
import { publicKeyOf } from "../cup/keys.js";

/** Who may ask, how often, and what an answer that went wrong tells. What the answers say, `leagueRoutes.integration.test.ts` proves. */

const ORIGIN = "http://localhost:3000";
const HOUR = 3_600_000;
const QUARTER = HOUR / 4;
const MATCH = "5c9f1f8e-0f0e-4c57-9d0f-6f1f4c0a7b11";
const ROUTES = ["GET me", "GET group", `GET player/${publicKeyOf("bob")}`, "POST seen", `GET rating?match=${MATCH}`] as const;
const GROUP: league.LeagueGroupTable = { week: "20270111", today: "20270112", rows: [{ kind: "bot", bot: "medium", today: { state: "hidden" }, points: 0 }] };

let now: number;
let pages: { [K in keyof LeagueRoutesOptions["pages"]]: ReturnType<typeof vi.fn<LeagueRoutesOptions["pages"][K]>> };
/** The paths that were left to the handlers after it. */
let passedOn: (string | undefined)[];
let server: ReturnType<typeof createHealthHttpServer>;

beforeEach(async () => {
  now = 1_800_000_000_000;
  passedOn = [];
  pages = {
    mine: vi.fn(async () => ({ status: "counting" as const })),
    group: vi.fn(async () => GROUP),
    player: vi.fn(async () => ({ league: null, rating: null })),
    rating: vi.fn(async () => ({ rating: null })),
    saw: vi.fn(async () => undefined)
  };
  const auth = { resolveToken: async (token: string) => (token === "stale" ? undefined : ({ id: `id of ${token}` } as never)) };
  server = createHealthHttpServer({ apiHandlers: [createLeagueHandler({ auth, pages, webOrigins: [ORIGIN], clock: () => now, dev: false, trustProxy: true }), async ({ url }) => (passedOn.push(url), false)] });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});
afterEach(() => {
  vi.restoreAllMocks();
  server.close();
});

const send = (route: string, who: string | undefined, body: string = JSON.stringify({ week: "20270104" }), from = "10.0.0.1"): Promise<Response> => {
  const [method, path] = route.split(" ") as [string, string];
  return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/league/${path}`, {
    method,
    headers: { origin: ORIGIN, "x-forwarded-for": from, ...(who === undefined ? {} : { authorization: `Bearer ${who}` }) },
    ...(method === "POST" ? { body } : {})
  });
};
const asked = (): number => Object.values(pages).reduce((sum, page) => sum + page.mock.calls.length, 0);
const answer = async (response: Response): Promise<unknown> => [response.status, await response.json()];

const CARD = ROUTES[2];

it.each(ROUTES)("%s: each is asked about their own account, and only a card is there for a guest too", async (route) => {
  if (route !== CARD) for (const guest of [undefined, "stale"]) expect(await answer(await send(route, guest))).toEqual([401, { error: "unauthorized" }]);
  expect(asked()).toBe(0);
  const response = await send(route, "ann");
  expect([response.status, response.headers.get("access-control-allow-origin"), response.headers.get("cache-control")]).toEqual([200, ORIGIN, "no-store"]);
  expect(asked()).toBe(1);
});

it("the account is that of the token, and a week that is none is not taken", async () => {
  await send("GET me", "ann");
  await send("GET group", "bob");
  expect(await answer(await send("POST seen", "eve"))).toEqual([200, { read: true }]);
  expect([pages.mine.mock.calls, pages.group.mock.calls, pages.saw.mock.calls]).toEqual([[["id of ann"]], [["id of bob"]], [["id of eve", "20270104"]]]);

  for (const body of ["", "{", "{}", '{"week":20270104}', '{"week":"2027-01-04"}', '{"week":"20270104","user":"ann"}']) {
    expect(await answer(await send("POST seen", "eve", body)), body).toEqual([400, { error: "invalid_input" }]);
  }
  expect(pages.saw).toHaveBeenCalledTimes(1);
});

it("a card and a game are asked for in the name of the account, and what can be no game is not looked for", async () => {
  await send(ROUTES[2], "ann");
  expect(await answer(await send(ROUTES[4], "ann"))).toEqual([200, { rating: null }]);
  expect([pages.player.mock.calls, pages.rating.mock.calls]).toEqual([[["id of ann", publicKeyOf("bob")]], [["id of ann", MATCH]]]);
  for (const query of ["", "?match=", "?match=room-1", `?match=${MATCH}%00`, `?game=${MATCH}`]) expect(await answer(await send(`GET rating${query}`, "ann")), query).toEqual([400, { error: "invalid_input" }]);
  expect(pages.rating).toHaveBeenCalledTimes(1);
});

it("a guest is told what is on a card as a guest: the server decides what of it is private", async () => {
  for (const guest of [undefined, "stale"]) expect(await answer(await send(CARD, guest))).toEqual([200, { league: null, rating: null }]);
  expect(pages.player.mock.calls).toEqual([[undefined, publicKeyOf("bob")], [undefined, publicKeyOf("bob")]]);
  expect(await answer(await send("GET player/x", undefined))).toEqual([404, { error: "not_found" }]);
});

it("guests at one address have as many cards in a quarter of an hour as the cards themselves have, and take none from an account", async () => {
  for (let nr = 0; nr < 120; nr += 1) await (await send(CARD, undefined)).arrayBuffer();
  expect(await answer(await send(CARD, undefined))).toEqual([429, { error: "rate_limited" }]);
  expect(asked()).toBe(120);
  expect((await send(CARD, undefined, undefined, "10.0.0.2")).status).toBe(200);
  expect((await send(CARD, "ann")).status).toBe(200);
  now += QUARTER;
  expect((await send(CARD, undefined)).status).toBe(200);
});

it("a field that the answer does not name stays on the server, wherever it stands", async () => {
  const [row] = GROUP.rows;
  pages.group.mockResolvedValue({ ...GROUP, seed: "5eed", rows: [{ ...row!, userId: "id of bob", today: { state: "hidden", points: 71 } }] } as never);
  expect(await (await send("GET group", "ann")).json()).toEqual(GROUP);
});

it("what is not there is not found, and other paths are left to others", async () => {
  for (const route of ["GET seen", "POST me", "GET week", "GET player", "POST player/x", "GET player/x"]) expect(await answer(await send(route, "ann")), route).toEqual([404, { error: "not_found" }]);
  expect(await answer(await send(`GET ../leagues`, "ann"))).toEqual([404, { error: "Not found" }]);
  pages.player.mockResolvedValue(undefined);
  expect(await answer(await send(ROUTES[2], "ann"))).toEqual([404, { error: "not_found" }]);
  expect((await send("OPTIONS me", undefined)).status).toBe(204);
  expect(passedOn).toEqual(["/leagues"]);
});

it("one account has 1200 requests in an hour, and takes none from another", async () => {
  for (let nr = 0; nr < 1_200; nr += 1) await (await send(ROUTES[nr % 2]!, "ann")).arrayBuffer();
  expect(asked()).toBe(1_200);
  expect(await answer(await send("GET me", "ann"))).toEqual([429, { error: "rate_limited" }]);
  expect((await send("GET me", "bob")).status).toBe(200);
  now += HOUR;
  expect((await send("GET me", "ann")).status).toBe(200);
});

it("a database that fails is told neither to the page nor in the log by its words: they quote accounts", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  pages.mine.mockRejectedValue(Object.assign(new Error("row of id of ann"), { code: "ECONNREFUSED" }));
  expect(await answer(await send("GET me", "ann"))).toEqual([500, { error: "internal_error" }]);
  expect(logged.mock.calls).toEqual([[expect.stringMatching(/^\[league\] route failed: .*ECONNREFUSED/u)]]);
  expect(JSON.stringify(logged.mock.calls)).not.toContain("ann");
});
