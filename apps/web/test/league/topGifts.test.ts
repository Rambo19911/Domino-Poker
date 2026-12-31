// @vitest-environment happy-dom
import { WALLET_LIMIT, type LoadoutChoice, type Parcel } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { openTopGifts, TOP_GIFTS, wearTopGifts } from "../../lib/league/topGifts";

/** The three gifts of the highest level, with a server that keeps what was opened and worn, and answers of it that are lost. */

const waits = (item: string | null, ref = item ?? "coins"): Parcel => ({ ref, kind: item === null ? "club" : "egg", coins: item === null ? WALLET_LIMIT : 0, item, why: { of: "newThing" } });
const THREE = Object.values(TOP_GIFTS).map(({ id }) => id);
const OTHERS = [waits("reward.title.the-host"), waits(null)];

const server = {
  parcels: [] as Parcel[],
  /** Each opening that did something. */
  opened: [] as string[],
  asked: 0,
  loadout: {} as LoadoutChoice,
  showcase: null as string[] | null,
  /** So many of the next answers of this address are lost, after the server has done what it was asked. */
  loses: {} as Record<string, number>,
  /** So many of the next questions to it never reach the server. */
  misses: {} as Record<string, number>,
  /** The address answers nothing at all. */
  hangs: null as string | null
};

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(server, { parcels: [...OTHERS, ...THREE.map((id) => waits(id))], opened: [], asked: 0, loadout: { back: "back.emerald-geometry" }, showcase: null, loses: {}, misses: {}, hangs: null });
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    const path = new URL(address).pathname;
    if (server.hangs === path) return new Promise(() => undefined);
    if (isNext(server.misses, path)) throw new TypeError("there is no line");
    const said = answer(path, init.method ?? "GET", init.body === undefined ? {} : (JSON.parse(String(init.body)) as Record<string, unknown>));
    if (isNext(server.loses, path)) throw new TypeError("the line is gone");
    return Response.json(said);
  });
});
afterEach(() => {
  expect(vi.getTimerCount(), "nothing goes on").toBe(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** Whether it is one of those that go wrong. */
function isNext(counts: Record<string, number>, path: string): boolean {
  const left = counts[path] ?? 0;
  if (left > 0) counts[path] = left - 1;
  return left > 0;
}

function answer(path: string, method: string, body: Record<string, unknown>): unknown {
  switch (`${method} ${path}`) {
    case "GET /parcels":
      server.asked += 1;
      return { parcels: server.parcels };
    case "POST /parcels/open": {
      const isThere = server.parcels.some(({ ref }) => ref === body.ref);
      server.parcels = server.parcels.filter(({ ref }) => ref !== body.ref);
      if (isThere) server.opened.push(String(body.ref));
      return { awarded: 0, balance: 5_000 };
    }
    case "PUT /store/loadout":
      server.loadout = body.loadout as LoadoutChoice;
      return { loadout: server.loadout, public: {}, saved: true };
    case "GET /store/loadout":
      return { loadout: server.loadout, public: {}, saved: true };
    case "GET /store/owned":
      return { owned: [TOP_GIFTS.title.id, TOP_GIFTS.emblem.id] };
    case "PUT /profile/me":
      server.showcase = body.showcase as string[];
      return { ...body, earned: ["trophy.league-champion"] };
    case "GET /profile/me":
      return { publicStats: true, showcase: server.showcase, earned: ["trophy.league-champion"] };
    default:
      throw new Error(`nobody asks ${method} ${path}`);
  }
}

it("opens the three, each once, tells the other tabs of it, and leaves what else waits", async () => {
  await openTopGifts("me");
  expect(localStorage.getItem("domino-poker-reward-taken")).not.toBeNull();
  expect(server.opened.sort()).toEqual([...THREE].sort());
  expect(server.parcels).toEqual(OTHERS);
  expect(server.asked, "nothing is asked again without a need").toBe(1);
});

it("asks for nothing where they were opened already", async () => {
  server.parcels = [...OTHERS];
  await openTopGifts("me");
  expect([server.opened, server.asked]).toEqual([[], 1]);
});

it.each([
  ["answers", "/parcels", "loses"],
  ["answers", "/parcels/open", "loses"],
  ["questions", "/parcels", "misses"],
  ["questions", "/parcels/open", "misses"]
] as const)("goes on after lost %s of %s, and opens none twice", async (_, path, goes) => {
  server[goes] = { [path]: 2 };
  const done = openTopGifts("me");
  await vi.runAllTimersAsync();
  await done;
  expect(server.opened.sort()).toEqual([...THREE].sort());
  expect(server.parcels).toEqual(OTHERS);
});

it("gives up where nothing comes, and they wait in the lobby", async () => {
  server.loses = { "/parcels": Infinity };
  const done = openTopGifts("me");
  await vi.runAllTimersAsync();
  await done;
  expect(server.asked).toBe(5);
  expect(server.opened).toEqual([]);
  expect(server.parcels).toHaveLength(5);
});

it("puts on the title and the emblem, and leaves the rest of what is worn", async () => {
  expect(await wearTopGifts("me")).toBe(true);
  expect(server.loadout).toEqual({ back: "back.emerald-geometry", title: TOP_GIFTS.title.id, medallion: TOP_GIFTS.emblem.id });
  expect(server.showcase, "a new trophy is shown by itself").toBeNull();
});

it("adds the trophy to those a player has chosen to show", async () => {
  server.showcase = ["trophy.club-host"];
  await wearTopGifts("me");
  await vi.waitFor(() => expect(server.showcase).toEqual(["trophy.club-host", "trophy.league-champion"]));
});

it("says so when it was not saved, or nobody answers, and it can be pressed again", async () => {
  server.loses = { "/store/loadout": 1 };
  expect(await wearTopGifts("me")).toBe(false);
  server.hangs = "/store/loadout";
  const waited = wearTopGifts("me");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await waited).toBe(false);
  server.hangs = null;
  expect(await wearTopGifts("me")).toBe(true);
  expect(server.loadout.title).toBe(TOP_GIFTS.title.id);
});
