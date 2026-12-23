import { CLASSIC_CONFIG, legalPlays, type ClassicEvent, type Seat, type Tile as ClassicTile } from "@domino-poker/core/classic";
import { autoMove, type MultiplayerEvent } from "@domino-poker/core/multiplayer";
import { LIGHTNING_SHOWN_MS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { openTable as openClassic, tableStep, wakeAt, type Control, type Table, type TableStep, type TableTimes } from "../../src/classic/classicTable.js";
import { RoomEngine } from "../../src/rooms/RoomEngine.js";
import { TABLE_TIMES } from "../classic/classicWorld.js";
import { FakeClock } from "../cup/fakeClock.js";
import { openTable, PACE, playWith } from "../cup/tableWorld.js";
import { owning, RoomWorld } from "./wholeGames.js";

/**
 * A tile that Lightning turns up is seen before the server plays on for anybody.
 * Nobody else waits, and a charge that turned nothing up changes no pause: that
 * would tell the table of it.
 */

/** An event of a game of Domino Poker, and when it happened. */
interface Told {
  readonly at: number;
  readonly event: MultiplayerEvent;
}

/** A room with two people beside each other and two bots. The people play at once. */
async function room(...owners: string[]): Promise<readonly Told[]> {
  const world = new RoomWorld({ owners: owning(...owners) });
  const told: Told[] = [];
  world.events.push = (...events) => told.push(...events.map(({ event }) => ({ at: world.clock.now(), event })));
  const people = [await world.connect("ann"), await world.connect("ben")];
  await world.seat(people);
  await world.start(people[0]!);
  while (world.state() !== undefined) world.step(people);
  return told;
}

/** A table of the cup. Whoever is not in `awake` lets the clock run out, until the autopilot plays for them. */
function cupTable(people: readonly (string | null)[], awake: readonly string[], lightningSeats: readonly Seat[]): readonly Told[] {
  const clock = new FakeClock();
  const told: Told[] = [];
  const world = openTable({ clock, people, lightningSeats, atUpdate: (_table, { events }) => void told.push(...events.map(({ event }) => ({ at: clock.now(), event }))) });
  playWith(world, awake, () => world.table.state() === "complete");
  return told;
}

/** Every move and bid that the server made for somebody, and how long after the last tile that was turned up. */
function serverMoves(told: readonly Told[], people: readonly string[]): { readonly afterStrike: number; readonly direct: boolean }[] {
  let struckAt: number | undefined;
  let direct = false;
  return told.flatMap(({ at, event }, nth) => {
    if (event.type === "TILE_REVEALED") [struckAt, direct] = [at, true];
    if (event.type !== "MOVE_ACCEPTED" || struckAt === undefined || told[nth + 1]?.event.type === "TILE_REVEALED") return [];
    const move = { afterStrike: at - struckAt, direct };
    direct = false;
    return people.includes(event.playerId) ? [] : [move];
  });
}

const withoutStrikes = (told: readonly Told[]): readonly Told[] => told.filter(({ event }) => event.type !== "TILE_REVEALED");
const strikesOf = (told: readonly Told[]): readonly Told[] => told.filter(({ event }) => event.type === "TILE_REVEALED");

/** The two games are the same, and so is every pause in them but the server's own just after a strike. */
function expectNoOtherWait(struck: readonly Told[], plain: readonly Told[], people: readonly string[]): void {
  const [one, other] = [withoutStrikes(struck), withoutStrikes(plain)];
  expect(one.map(({ event }) => event.type)).toEqual(other.map(({ event }) => event.type));
  const strikes = strikesOf(struck).map(({ at }) => at);
  one.slice(1).forEach(({ at, event }, nth) => {
    const [pause, usual] = [at - one[nth]!.at, other[nth + 1]!.at - other[nth]!.at];
    const waits = event.type === "MOVE_ACCEPTED" && !people.includes(event.playerId) && strikes.some((strike) => at - strike <= LIGHTNING_SHOWN_MS && at > strike);
    if (waits) expect(pause).toBeGreaterThanOrEqual(usual);
    else expect(pause, `${nth} ${event.type}`).toBe(usual);
  });
}

describe("Domino Poker in a room", () => {
  it("a bot moves once the tile has been shown, and nobody else waits", async () => {
    const struck = await room("ann", "ben");
    expect(strikesOf(struck)).toHaveLength(2);
    const moves = serverMoves(struck, ["1", "2"]);
    expect(Math.min(...moves.map(({ afterStrike }) => afterStrike))).toBe(LIGHTNING_SHOWN_MS);
    expectNoOtherWait(struck, await room(), ["1", "2"]);
  });
});

describe("at a table of the cup", () => {
  it("a bot moves once the tile has been shown, and nobody else waits", () => {
    const table = (seats: readonly Seat[]) => cupTable(["ann", "ben", null, null], ["ann", "ben"], seats);
    const struck = table([0, 1]);
    expect(strikesOf(struck)).toHaveLength(2);
    expect(Math.min(...serverMoves(struck, ["1", "2"]).map(({ afterStrike }) => afterStrike))).toBe(LIGHTNING_SHOWN_MS);
    expectNoOtherWait(struck, table([]), ["1", "2"]);
  });

  it("the autopilot waits as a bot does", () => {
    const struck = cupTable(["ann", "ben", "cid", "dan"], [], [0, 1, 2, 3]);
    expect(strikesOf(struck)).toHaveLength(4);
    expect(Math.min(...serverMoves(struck, []).map(({ afterStrike }) => afterStrike))).toBe(LIGHTNING_SHOWN_MS);
    // The whole match is longer by no more than the rest of one showing for each owner.
    const plain = cupTable(["ann", "ben", "cid", "dan"], [], []);
    expect(struck.at(-1)!.at - plain.at(-1)!.at).toBeLessThanOrEqual(4 * (LIGHTNING_SHOWN_MS - 1.4 * PACE.botPaceMs));
  });
});

describe("a charged tile of Domino Poker that finds nothing to turn up", () => {
  it("is not remembered as a strike", async () => {
    const world = new RoomWorld({ owners: owning("ann") });
    const ann = await world.connect("ann");
    await world.seat([ann], 1);
    await world.start(ann);
    const playsCharge = (): boolean => {
      const { currentTurn: turn, lightning } = world.state()!;
      const move = turn?.playerId === "1" && turn.phase === "playing" ? autoMove(world.state()!, "1") : undefined;
      const charged = lightning!.charges[0]?.tile;
      return move !== undefined && charged !== undefined && JSON.stringify(move.tile) === JSON.stringify(charged);
    };
    while (!playsCharge()) world.step([ann]);
    const state = world.state()!;
    const { tile, declaredNumber } = autoMove(state, "1")!;
    const dispatched = (revealed: NonNullable<typeof state.lightning>["revealed"]) => {
      const engine = new RoomEngine({ clock: world.clock.now, scheduler: { schedule: () => undefined, cancel: () => undefined }, initialState: { ...state, lightning: { ...state.lightning!, revealed } } });
      const result = engine.dispatch({ type: "SUBMIT_MOVE", gameId: state.gameId, requestId: "charged", playerId: "1", turnId: state.currentTurn!.turnId, now: 0, tile, ...(declaredNumber === undefined ? {} : { declaredNumber }) });
      expect(result.accepted).toBe(true);
      return engine.struckAt;
    };
    const everyOther = state.coreState.players.slice(1).flatMap(({ hand }, nth) => hand.map((held) => ({ seat: (nth + 1) as Seat, tile: held })));
    expect(dispatched([])).toBe(world.clock.now());
    expect(dispatched(everyOther)).toBeUndefined();
  });
});

describe("Classic in a room", () => {
  const T0 = 1_000_000;
  const PEOPLE = ["player", "player", "player", "player"] as const;
  type Controls = readonly [Control, Control, Control, Control];

  /** The turn of the seat to move, which holds a tile that fits. */
  const playingOf = (table: Table) => {
    if (table.game.phase.kind !== "playing") throw new Error("no round in play");
    return table.game.phase;
  };
  /** The seat to move plays `tile`, or the first that fits. */
  function play(table: Table, now: number, tile?: ClassicTile, times: TableTimes = TABLE_TIMES): TableStep {
    const { hands, turn, line } = playingOf(table);
    const move = legalPlays(hands[turn], line).find((one) => tile === undefined || one.tile === tile)!;
    return tableStep(table, { type: "PLAY", seat: turn, turnId: table.game.turnId, tile: move.tile, end: move.end }, now, times);
  }
  /** A table where the seat to move plays its charged tile first; `opens`: there is a tile left to turn up. */
  function charged(seed: string, controls: Controls, opens: boolean): { readonly table: Table; readonly tile: ClassicTile } {
    const { table } = openClassic({ matchId: "room:m1", setup: { seed, target: 100 }, controls }, T0, TABLE_TIMES);
    const { hands, turn, line } = playingOf(table);
    const { tile } = legalPlays(hands[turn], line)[0]!;
    const others = hands.flatMap((hand, seat) => (seat === turn ? [] : hand.map((held) => ({ seat: seat as Seat, tile: held }))));
    return { tile, table: { ...table, game: { ...table.game, lightning: { seed: "charge", charges: [{ seat: turn, fromRound: 1, tile }], revealed: opens ? [] : others } } } };
  }
  const passes = (events: readonly ClassicEvent[]): number => events.filter(({ type }) => type === "PASSED").length;
  /** A deal in which that many players pass after the charged tile. */
  const dealWith = (passing: number): string => {
    const seed = Array.from({ length: 400 }, (_, nth) => `pace-${nth}`).find((one) => {
      const { table, tile } = charged(one, PEOPLE, true);
      const { events } = play(table, T0, tile);
      return passes(events) === passing && events.some(({ type }) => type === "TILE_REVEALED") && !events.some(({ type }) => type === "ROUND_ENDED");
    });
    expect(seed, `no deal with ${passing} passes`).toBeDefined();
    return seed!;
  };
  const allBut = (person: Seat, control: Control): Controls => PEOPLE.map((own, seat) => (seat === person ? own : control)) as unknown as Controls;
  const moverOf = (seed: string): Seat => playingOf(charged(seed, PEOPLE, true).table).turn;

  it.each(["bot", "away"] as const)("a seat that is %s is moved once the tile has been shown; the clock runs as ever", (control) => {
    const seed = dealWith(0);
    const { table, tile } = charged(seed, allBut(moverOf(seed), control), true);
    const now = T0 + 5_000;
    const after = play(table, now, tile).table;
    expect(wakeAt(after)).toBe(now + LIGHTNING_SHOWN_MS);
    expect(after.pace).toMatchObject({ opensAt: now, endsAt: now + TABLE_TIMES.turnMs });
  });

  it("the passes that are told meanwhile count: it is the longer of the two times, not the sum", () => {
    const seed = dealWith(1);
    const { table, tile } = charged(seed, allBut(moverOf(seed), "bot"), true);
    expect(wakeAt(play(table, T0, tile).table)).toBe(T0 + Math.max(LIGHTNING_SHOWN_MS, CLASSIC_CONFIG.passPauseMs + TABLE_TIMES.botMs));
  });

  it("a charged tile that finds nothing to turn up changes no pause", () => {
    const seed = dealWith(0);
    const { table, tile } = charged(seed, allBut(moverOf(seed), "bot"), false);
    const { table: after, events } = play(table, T0, tile);
    expect(events.map(({ type }) => type)).toEqual(["PLAYED"]);
    expect(wakeAt(after)).toBe(T0 + TABLE_TIMES.botMs);
  });

  it("a person who plays at once after it does not cut it short", () => {
    const seed = dealWith(0);
    const person = moverOf(seed);
    const { table, tile } = charged(seed, PEOPLE, true);
    const struck = play(table, T0, tile).table;
    const next = playingOf(struck).turn;
    const bots = [0, 1, 2, 3].filter((seat) => seat !== person && seat !== next).reduce<Table>((now, seat) => tableStep(now, { type: "CONTROL", seat: seat as Seat, control: "bot" }, T0, TABLE_TIMES).table, struck);
    const { table: after, events } = play(bots, T0 + 300);
    expect(passes(events)).toBe(0);
    expect(wakeAt(after)).toBe(T0 + LIGHTNING_SHOWN_MS);
  });

  it("a seat handed to a bot just after it waits too, and never past its clock", () => {
    const seed = dealWith(0);
    const { table, tile } = charged(seed, PEOPLE, true);
    const handed = (times: TableTimes): number | null => {
      const struck = play(table, T0, tile, times).table;
      return wakeAt(tableStep(struck, { type: "CONTROL", seat: playingOf(struck).turn, control: "away" }, T0 + 100, times).table);
    };
    expect(handed(TABLE_TIMES)).toBe(T0 + LIGHTNING_SHOWN_MS);
    expect(handed({ ...TABLE_TIMES, turnMs: 1_000 })).toBe(T0 + 1_000);
  });

  it("with a tempo of 0 nothing waits", () => {
    const seed = dealWith(0);
    const { table, tile } = charged(seed, allBut(moverOf(seed), "bot"), true);
    expect(wakeAt(play(table, T0, tile, { ...TABLE_TIMES, botMs: 0 }).table)).toBe(T0);
  });
});
