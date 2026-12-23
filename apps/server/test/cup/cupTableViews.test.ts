import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import {
  FOUR,
  hex,
  openTable,
  playWith,
  restoreTable,
  SEED,
  tileName,
  tilesIn,
  type TableOptions,
  type World
} from "./tableWorld.js";
import { publicKeyOf } from "./keys.js";

/** Every secret a table is built from, as it would look inside JSON. */
function secretsOf(world: World): string[] {
  const { stage, tableNo } = world.input.table;
  const dealSeeds = [1, 2, 3].flatMap((round) => [0, 1].map((attempt) => cup.dealSeed(SEED, stage, tableNo, round, attempt)));
  return [hex(SEED), ...dealSeeds];
}

const people = (world: World): string[] =>
  world.input.table.seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : []));

/** What each person holds right now, as their own view says. */
function handsNow(world: World): Map<string, string[]> {
  return new Map(people(world).map((userId) => [userId, world.table.seatView(userId)!.you.hand.map(tileName)]));
}

/**
 * Checks, at one instant of a match, everything the two views promise. Returns
 * how many tiles are hidden, so a test can prove it looked while tiles were hidden.
 */
function lookAt(world: World, seenUpdates: number): number {
  const view = world.table.publicView();
  const json = JSON.stringify(view);
  const hands = handsNow(world);
  const hidden = view.seats.reduce((sum, seat) => sum + seat.handCount, 0);
  const shown = new Set(tilesIn(view));

  // The public view: no hand, no seed, and exactly the tiles that were played.
  expect(json).not.toMatch(/"hand"\s*:/);
  expect(json).not.toContain("timeoutsInARow");
  for (const secret of secretsOf(world)) {
    expect(json).not.toContain(secret);
  }
  expect(shown.size).toBe(view.game.phase === "gameEnd" ? shown.size : 28 - hidden);
  for (const [userId, hand] of hands) {
    expect(hand.filter((tile) => shown.has(tile)), `a tile of ${userId}'s hand in the public view`).toEqual([]);
  }

  // What the table told since the last look: nothing but tiles that are on the table by now.
  for (const update of world.updates.slice(seenUpdates)) {
    const told = JSON.stringify(update);
    expect(told).not.toMatch(/"hand"\s*:/);
    for (const secret of secretsOf(world)) {
      expect(told).not.toContain(secret);
    }
    for (const [userId, hand] of hands) {
      expect(hand.filter((tile) => tilesIn(update).includes(tile)), `a tile of ${userId}'s hand in an update`).toEqual([]);
    }
  }

  // Each seat's view: the public view and that seat's hand, nobody else's.
  for (const userId of hands.keys()) {
    const mine = world.table.seatView(userId)!;
    const { you, ...rest } = mine;
    const seat = view.seats[you.seat]!;
    expect(rest).toEqual(view);
    expect(seat).toMatchObject({ kind: "user", publicKey: publicKeyOf(userId) });
    expect(you.hand).toHaveLength(seat.handCount);
    expect(JSON.stringify(mine).match(/"hand"\s*:/g)).toHaveLength(1);
    const seen = new Set(tilesIn(mine));
    for (const [other, hand] of hands) {
      if (other !== userId) {
        expect(hand.filter((tile) => seen.has(tile)), `a tile of ${other}'s hand in ${userId}'s view`).toEqual([]);
      }
    }
    for (const secret of secretsOf(world)) {
      expect(JSON.stringify(mine)).not.toContain(secret);
    }
  }
  expect(world.table.seatView("eve")).toBeUndefined();
  return hidden;
}

/** Plays a whole match, looking before and after every single action. Returns how often tiles were hidden when it looked. */
function watchWholeMatch(world: World, players: readonly string[]): number {
  let looksWithHiddenTiles = 0;
  let seenUpdates = 0;
  const look = (): boolean => {
    if (lookAt(world, seenUpdates) > 0) {
      looksWithHiddenTiles += 1;
    }
    seenUpdates = world.updates.length;
    return world.table.state() === "complete";
  };
  playWith(world, players, look);
  return looksWithHiddenTiles;
}

describe("what the views show over a whole match", () => {
  it.each<[string, TableOptions, readonly string[]]>([
    ["four people who all play", {}, FOUR],
    ["two people playing and two left to the clock and the autopilot", {}, ["ann", "cid"]],
    ["nobody playing", {}, []],
    ["a heat with two bots", { people: ["ann", null, "cid", null] }, ["ann", "cid"]],
    ["a heat with three bots and a person who left", { people: [null, "ben", null, null] }, []],
    ["a final", { stage: 2, tableNo: 0 }, ["ann", "ben", "dan"]]
  ])("%s: the public view never holds a hidden tile, and each seat's view only its own", (_what, options, players) => {
    const world = openTable(options);

    const looksWithHiddenTiles = watchWholeMatch(world, players);

    expect(world.table.result()!.rounds).toHaveLength(3);
    // 3 rounds of 32 actions, and tiles are hidden at all but the last of each round.
    expect(looksWithHiddenTiles).toBeGreaterThan(3 * 31);
  });

  it("the same holds for a table rebuilt from a checkpoint", () => {
    const first = openTable();
    playWith(first, ["ann", "ben"], () => first.checkpoints.length === 1);
    const rebuilt = restoreTable(JSON.stringify(first.checkpoints[0]), { dealAttempt: 1 });

    expect(watchWholeMatch(rebuilt, ["ann", "ben"])).toBeGreaterThan(2 * 31);
  });

  it("before play starts the public view shows no tile at all, and each person sees seven", () => {
    const world = openTable({ people: ["ann", "ben", "cid", null] });

    expect(tilesIn(world.table.publicView())).toEqual([]);
    expect(world.table.publicView().seats.map((seat) => seat.handCount)).toEqual([7, 7, 7, 7]);
    for (const userId of ["ann", "ben", "cid"]) {
      expect(tilesIn(world.table.seatView(userId))).toHaveLength(7);
    }
    expect(lookAt(world, 0)).toBe(28);
  });

  it("the result of a match holds no seed; its tie keys are not the seed", () => {
    const world = openTable();
    watchWholeMatch(world, []);

    const json = JSON.stringify(world.table.result());

    for (const secret of secretsOf(world)) {
      expect(json).not.toContain(secret);
    }
    expect(json).not.toMatch(/"hand"\s*:/);
  });
});

describe("a patron at a cup table", () => {
  const badges = (view: cup.PublicTableView | undefined): unknown[] => view!.seats.map((seat) => ("patron" in seat ? seat.patron : undefined));

  it("wears the badge in every view of the match, for the seats and for who watches, and in nothing that is kept", () => {
    const world = openTable({ people: ["ann", "ben", "cid", null], patrons: ["ben", "somebody-elsewhere"], startsIn: 1_000 });
    const seen = new Set<string>();
    playWith(world, FOUR, () => {
      seen.add(JSON.stringify([badges(world.table.publicView()), badges(world.table.seatView("ann"))]));
      return world.results.length === 1;
    });
    const ben = [undefined, true, undefined, undefined];
    expect([...seen]).toEqual([JSON.stringify([ben, ben])]);
    expect(world.results).toHaveLength(1);
    expect(world.checkpoints.length).toBeGreaterThan(0);
    expect(JSON.stringify([world.checkpoints, world.results, world.updates])).not.toContain("patron");
  });

  it("has it again at a table rebuilt after a restart", () => {
    const options: TableOptions = { patrons: ["dan"] };
    const world = openTable(options);
    playWith(world, FOUR, () => world.checkpoints.length === 1);
    expect(badges(restoreTable(JSON.stringify(world.checkpoints[0]), { ...options, dealAttempt: 1 }).table.publicView())).toEqual([undefined, undefined, undefined, true]);
  });

  it("at a table without one no view says a word of it", () => {
    const world = openTable({ people: [...FOUR] });
    expect(JSON.stringify([world.table.publicView(), world.table.seatView("ann")])).not.toContain("patron");
  });
});
