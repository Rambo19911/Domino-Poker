import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { cup } from "@domino-poker/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { lookAtEverything } from "../cup/secrecy.js";
import { FOUR } from "../cup/tableWorld.js";
import { owning, playClassicRoom, playCupTable, playRoom, type Sent, type Tile, type WholeGame } from "./wholeGames.js";

/**
 * What Lightning must never tell: its seed, whoever else has a charged tile
 * and which, and a tile it has not turned up. Whole games of every kind with
 * four owners are played, and every frame every connection was sent is held
 * against what was true at the instant it was sent.
 */

// The log of every action in a room is off unless asked for as the server starts.
const logs = vi.hoisted(() => {
  process.env.MP_ACTION_LOG = "1";
  return { dir: "" };
});
vi.hoisted(() => {
  process.env.MP_ACTION_LOG_DIR = `${process.env.TEMP ?? process.env.TMPDIR ?? "/tmp"}/lightning-log-${process.pid}`;
});

const lines: string[] = [];

beforeAll(() => {
  logs.dir = process.env.MP_ACTION_LOG_DIR!;
  for (const method of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...said: unknown[]) => void lines.push(said.map(String).join(" ")));
  }
});

afterAll(() => {
  vi.restoreAllMocks();
  rmSync(logs.dir, { recursive: true, force: true });
});

const nameOf = (tile: Tile): string => [tile.side1, tile.side2].sort().join("-");

/** Every tile anywhere in a value, written either way the games write one. */
function tilesIn(value: unknown): string[] {
  if (value === null || typeof value !== "object") return [];
  const { side1, side2, left, right } = value as Record<string, unknown>;
  const own = [[side1, side2], [left, right]].flatMap(([a, b]) => (typeof a === "number" && typeof b === "number" ? [nameOf({ side1: a, side2: b })] : []));
  return [...own, ...Object.values(value).flatMap(tilesIn)];
}

/** What stands under `key`, wherever in the value it is. */
function under(key: string, value: unknown): unknown[] {
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([name, held]) => [...(name === key ? [held] : []), ...under(key, held)]);
}

/** Every run of eight characters of a seed: a part of it as short as that is a leak too. */
const partsOf = (seed: string): string[] => Array.from({ length: seed.length - 7 }, (_, from) => seed.slice(from, from + 8));

/** The words of the engine's own state, which no frame and no line has a use for. */
const INNER_WORDS = /lightning|charges|fromRound|masterSeed|"seed"/u;

function expectNoSeed(text: string, seeds: readonly string[]): void {
  expect(seeds.flatMap(partsOf).filter((part) => text.toLowerCase().includes(part)), "a part of a seed").toEqual([]);
  expect(text).not.toMatch(INNER_WORDS);
}

function expectNothingHidden({ seat, payload, truth }: Sent, seeds: readonly string[]): void {
  expectNoSeed(payload, seeds);
  const frame: unknown = JSON.parse(payload);
  const shown = new Set(tilesIn(frame));
  const faceUp = truth.revealed.map(({ tile }) => nameOf(tile));
  const hidden = truth.hands.flatMap((hand, holder) => (holder === seat ? [] : hand.map(nameOf))).filter((tile) => !faceUp.includes(tile));
  expect(hidden.filter((tile) => shown.has(tile)), `a tile another seat holds, sent to seat ${seat}: ${payload}`).toEqual([]);
  for (const charged of under("chargedTile", frame)) {
    expect(seat, "someone without a seat was told of a charged tile").not.toBeNull();
    expect(charged).toEqual(truth.charged[seat!]);
  }
  for (const revealed of under("revealed", frame)) {
    expect(revealed).toEqual(truth.revealed);
  }
}

/** The frames that show the table as it is, each with what it says is face up. */
function tableFrames(game: WholeGame, type: RegExp): { readonly seat: Sent["seat"]; readonly truth: Sent["truth"]; readonly revealed: unknown; readonly charged: unknown }[] {
  return game.sent
    .filter(({ payload }) => type.test(payload))
    .map(({ seat, truth, payload }) => {
      const frame: unknown = JSON.parse(payload);
      return { seat, truth, revealed: under("revealed", frame)[0], charged: under("chargedTile", frame)[0] };
    });
}

function expectAllTold(game: WholeGame, type: RegExp, receivers: readonly Sent["seat"][]): void {
  const frames = tableFrames(game, type);
  for (const receiver of receivers) {
    const own = frames.filter(({ seat }) => seat === receiver);
    // Whoever sits or watches is shown every tile that is face up, in every frame, and none is ever listed empty.
    expect(own.map(({ revealed }) => revealed)).toEqual(own.map(({ truth }) => (truth.revealed.length > 0 ? truth.revealed : undefined)));
    expect(own.filter(({ revealed }) => revealed !== undefined).length, `frames with a tile face up, to seat ${receiver}`).toBeGreaterThan(5);
    // An owner is shown their own charged tile for as long as it is charged; a spectator none.
    expect(own.map(({ charged }) => charged)).toEqual(own.map(({ truth }) => (receiver === null ? undefined : truth.charged[receiver])));
    expect(own.some(({ charged }) => charged !== undefined)).toBe(receiver !== null);
  }
}

const EVERYONE = [0, 1, 2, 3] as const;

describe("four owners of Lightning at one table: nobody is sent what they may not know", () => {
  it("Domino Poker in a room, the log of its actions included", async () => {
    const game = await playRoom({ owners: owning(...FOUR) });

    for (const sent of game.sent) expectNothingHidden(sent, game.seeds);
    expectAllTold(game, /^\{"type":"STATE_SNAPSHOT"/u, EVERYONE);
    expect(game.world.events.filter(({ event }) => event.type === "TILE_REVEALED")).toHaveLength(4);
    // Those in the lobby are told of the room, and of no tile in it.
    const outside = game.sent.filter(({ seat }) => seat === null);
    expect(outside.length).toBeGreaterThan(10);
    expect(outside.flatMap(({ payload }) => tilesIn(JSON.parse(payload)))).toEqual([]);

    const written = readdirSync(logs.dir).map((file) => readFileSync(join(logs.dir, file), "utf8"));
    expect(written.join("")).toContain("TILE_REVEALED");
    for (const text of [...written, ...lines]) {
      expect(text).not.toMatch(/chargedTile/u);
      expectNoSeed(text, game.seeds);
    }
    // The only tile a line names is the one that was played in it, or leads the trick.
    const named = written.flatMap((text) => [...text.matchAll(/(\w+)=\d\|\d/gu)].map(([, name]) => name));
    expect(new Set(named)).toEqual(new Set(["tile"]));
  });

  it("Classic in a room with spectators", async () => {
    const game = await playClassicRoom({ owners: owning(...FOUR) });

    for (const sent of game.sent) expectNothingHidden(sent, game.seeds);
    expectAllTold(game, /^\{"type":"CLASSIC_(STATE|EVENT)"/u, [...EVERYONE, null]);
    for (const text of [...game.logged, ...lines]) {
      expectNoSeed(text, game.seeds);
      expect(text).not.toMatch(/side1|chargedTile/u);
    }
    expect(game.logged.length).toBeGreaterThan(0);
  });

  it("a table of the cup with a watcher, and what the cup's own pages show of it", async () => {
    const game = await playCupTable({ lightningSeats: EVERYONE });

    for (const sent of game.sent) expectNothingHidden(sent, game.seeds);
    // The cup's own check reads the deals from the seed; and an open page from before Lightning refuses a message its schema does not take.
    expect(lookAtEverything(game.world).withHiddenTiles).toBeGreaterThan(100);
    expectAllTold(game, /^\{"type":"CUP_TABLE(_PUBLIC)?"/u, [...EVERYONE, null]);
    // The live topics and the admin's page are made of these views, cut down once more.
    const [live] = game.world.tables.publicViews(game.world.inputs[0]!.cupId);
    const now = JSON.stringify(cup.tableNow(live!.view, live!.watchers));
    expectNoSeed(now, game.seeds);
    expect(tilesIn(JSON.parse(now))).toEqual([]);
    // Nothing failed on the way: a failure inside a table is caught there and only logged.
    expect(game.logged).toEqual([]);
    // What is written down for a restart holds no seed and no hand.
    const saved = JSON.stringify(game.world.sink.checkpoints);
    expect(game.seeds.flatMap(partsOf).filter((part) => saved.includes(part))).toEqual([]);
    expect(saved).not.toMatch(/"seed"|masterSeed/u);
  });
});

describe("the check itself", () => {
  it("finds a seed, another's charged tile, and a hidden tile in a frame that holds one", async () => {
    const { sent, seeds } = await playCupTable({ lightningSeats: EVERYONE });
    const one = sent.find(({ seat, truth }) => seat === 0 && truth.charged[1] !== undefined && truth.charged[1] !== truth.hands[1]![0])!;
    const bad = (extra: object): Sent => ({ ...one, payload: JSON.stringify({ type: "X", ...extra }) });

    expect(() => expectNothingHidden(bad({}), seeds)).not.toThrow();
    expect(() => expectNothingHidden(bad({ id: seeds[0]!.slice(20, 30) }), seeds)).toThrow(/part of a seed/u);
    expect(() => expectNothingHidden(bad({ chargedTile: one.truth.charged[1] }), seeds)).toThrow();
    expect(() => expectNothingHidden({ ...bad({ chargedTile: { side1: 9, side2: 9 } }), seat: null }, seeds)).toThrow(/without a seat/u);
    expect(() => expectNothingHidden(bad({ line: { left: one.truth.hands[2]![0]!.side2, right: one.truth.hands[2]![0]!.side1 } }), seeds)).toThrow(/another seat holds/u);
  });
});
