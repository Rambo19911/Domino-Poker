import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { parseCheckpoint } from "../../src/cup/tableCheckpoint.js";
import {
  act,
  expectedDeal,
  FOUR,
  handsOf,
  MOVE_CLOCK,
  openTable,
  PACE,
  playOut,
  playWith,
  restoreTable,
  tileName,
  turnOf,
  userAt,
  type TableOptions,
  type Tile,
  type World
} from "./tableWorld.js";

/**
 * How many rounds a table plays is decided by its stage and given to it when it
 * is opened. Most tests here use short matches; one kind of test plays the 40
 * rounds of a final, because only that shows what a long match does.
 */

const bySeat = (deck: readonly Tile[]): Tile[][] => [0, 1, 2, 3].map((seat) => deck.slice(seat * 7, seat * 7 + 7));
const upTo = (rounds: number): number[] => Array.from({ length: rounds }, (_, index) => index + 1);
const FINAL = { stage: 2, tableNo: 0, rounds: 40 } as const;

/** Plays a table to its end with nobody acting, noting the hands of every round as it is dealt. */
function dealsOfWholeMatch(world: World): Map<number, (readonly Tile[] | undefined)[]> {
  const seen = new Map<number, (readonly Tile[] | undefined)[]>();
  const look = (): boolean => {
    const { currentRound, phase } = world.table.publicView().game;
    if (phase === "bidding" && !seen.has(currentRound)) {
      seen.set(currentRound, handsOf(world));
    }
    return world.table.state() === "complete";
  };
  look();
  world.table.start();
  world.clock.runUntil(look);
  return seen;
}

describe("a table plays the number of rounds it is opened with", () => {
  it.each([1, 2, 7])("%i: that many rounds, each from its own deal seed, and a checkpoint after each but the last", (rounds) => {
    const world = openTable({ rounds });
    expect(world.table.publicView().game).toMatchObject({ currentRound: 1, totalRounds: rounds });

    const deals = dealsOfWholeMatch(world);
    const result = world.table.result()!;

    expect(result.rounds.map((round) => round.round)).toEqual(upTo(rounds));
    expect(world.checkpoints.map((checkpoint) => checkpoint.rounds.length)).toEqual(upTo(rounds - 1));
    expect(world.results).toEqual([result]);
    for (const round of upTo(rounds)) {
      expect(deals.get(round), `round ${round}`).toEqual(bySeat(expectedDeal(world.input, round)));
    }
    expect(world.table.publicView().game).toMatchObject({ phase: "gameEnd", currentRound: rounds, totalRounds: rounds });
  });

  it("the number of rounds does not change a deal: the first rounds of a longer match are the same deals", () => {
    const short = dealsOfWholeMatch(openTable({ rounds: 2 }));
    const long = dealsOfWholeMatch(openTable({ rounds: 5 }));

    expect(long.get(1)).toEqual(short.get(1));
    expect(long.get(2)).toEqual(short.get(2));
    expect([...long.keys()]).toEqual([1, 2, 3, 4, 5]);
  });

  it("the result counts points, exact bids and the last round over all the rounds that were played", () => {
    const world = openTable({ rounds: 7, people: ["ann", "ben", null, null] });
    world.table.start();
    playWith(world, ["ann"], () => world.table.state() === "complete");
    const result = world.table.result()!;

    for (const seat of result.seats) {
      const mine = result.rounds.map((round) => round.seats[seat.seat]);
      expect(mine).toHaveLength(7);
      expect(seat.points).toBe(mine.reduce((sum, round) => sum + round.points, 0));
      expect(seat.exactBids).toBe(mine.filter((round) => round.bid === round.tricksWon).length);
      expect(seat.lastRoundPoints).toBe(mine[6]!.points);
    }
    expect(result.ranking).toEqual(cup.rankTable(result.seats));
    expect(world.table.publicView().seats.map((seat) => seat.points)).toEqual(result.seats.map((seat) => seat.points));
  });

  it("four players who use the whole clock every time: a round lasts 32 move clocks and 33 server paces", () => {
    const rounds = 2;
    const world = openTable({ rounds });
    const startedAt = world.clock.now();
    world.table.start();
    world.clock.runUntil(() => {
      const turn = turnOf(world);
      if (turn !== undefined) {
        world.clock.advance(world.table.publicView().game.deadlineAt! - world.clock.now());
        act(world, userAt(world, turn.seat)!);
      }
      return world.table.state() === "complete";
    });

    expect(world.clock.now() - startedAt).toBe(rounds * (32 * MOVE_CLOCK + 33 * PACE.botPaceMs));
  });
});

describe("what a table refuses as its number of rounds", () => {
  const opening = (rounds: unknown): (() => unknown) => () => openTable({ rounds: rounds as number });

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, undefined, "7"])("%s is not a whole number", (rounds) => {
    expect(opening(rounds)).toThrow("whole number of rounds");
  });

  it.each([0, -3, 51])("%i is refused by the game itself, in the game's own words", (rounds) => {
    expect(opening(rounds)).toThrow(`Number of rounds must be an integer`);
    expect(opening(rounds)).toThrow(`Received ${rounds}`);
  });
});

describe("the 40 rounds of a final", () => {
  const world = openTable(FINAL);
  const deals = dealsOfWholeMatch(world);
  const result = world.table.result()!;

  it("are all played: 40 rounds, 39 checkpoints, one result", () => {
    expect(result.rounds.map((round) => round.round)).toEqual(upTo(40));
    expect(world.checkpoints.map((checkpoint) => checkpoint.rounds.length)).toEqual(upTo(39));
    expect(world.results).toEqual([result]);
    expect(world.table.state()).toBe("complete");
    expect(world.clock.pendingTimers()).toBe(0);
  });

  it("are 40 different deals, each from its own deal seed", () => {
    for (const round of upTo(40)) {
      expect(deals.get(round), `round ${round}`).toEqual(bySeat(expectedDeal(world.input, round)));
    }
    const distinct = new Set(upTo(40).map((round) => deals.get(round)!.map((hand) => hand!.map(tileName).join(" ")).join("|")));
    expect(distinct.size).toBe(40);
  });

  it("give a result over all 40: points, exact bids, the last round, and rankTable's places", () => {
    for (const seat of result.seats) {
      const mine = result.rounds.map((round) => round.seats[seat.seat]);
      expect(seat.points).toBe(mine.reduce((sum, round) => sum + round.points, 0));
      expect(seat.exactBids).toBe(mine.filter((round) => round.bid === round.tricksWon).length);
      expect(seat.lastRoundPoints).toBe(mine[39]!.points);
    }
    expect(result.ranking).toEqual(cup.rankTable(result.seats));
    expect(result.ranking.map((seat) => seat.kind === "user" && seat.place)).toEqual([1, 2, 3, 4]);
  });

  it("the last checkpoint, after round 39, is still a valid one and stays small", () => {
    const last = JSON.stringify(world.checkpoints[38]);

    expect(parseCheckpoint(JSON.parse(last))).toEqual(JSON.parse(last));
    expect(Buffer.byteLength(last)).toBeLessThan(32 * 1024);
    // It grows only by the round records: the game between rounds is the same size every time.
    const first = JSON.stringify(world.checkpoints[0]);
    const perRound = (Buffer.byteLength(last) - Buffer.byteLength(first)) / 38;
    expect(perRound).toBeLessThan(250);
  });
});

describe("a crash in round k of 40 replays only round k", () => {
  const whole = openTable(FINAL);
  whole.table.start();
  playOut(whole);
  const rebuiltIn = (round: number, options: TableOptions = {}): World =>
    restoreTable(JSON.stringify(whole.checkpoints[round - 2]), { ...FINAL, ...options });

  it.each([2, 17, 40])("round %i: the rounds before it keep their records and their deal attempt", (round) => {
    const rebuilt = rebuiltIn(round, { dealAttempt: 1 });

    expect(rebuilt.table.publicView().game).toMatchObject({ phase: "bidding", currentRound: round, totalRounds: 40 });
    expect(handsOf(rebuilt)).toEqual(bySeat(expectedDeal(rebuilt.input, round, 1)));
    expect(handsOf(rebuilt)).not.toEqual(bySeat(expectedDeal(rebuilt.input, round, 0)));
    rebuilt.table.start();
    const result = playOut(rebuilt);

    expect(result.rounds.slice(0, round - 1)).toEqual(whole.table.result()!.rounds.slice(0, round - 1));
    expect(result.rounds.map((played) => played.dealAttempt)).toEqual(upTo(40).map((played) => (played < round ? 0 : 1)));
    expect(rebuilt.checkpoints.map((checkpoint) => checkpoint.rounds.length)).toEqual(upTo(39).filter((rounds) => rounds >= round));
    expect(rebuilt.updates.flatMap((update) => update.events).filter((entry) => entry.event.type === "ROUND_RESULT")).toHaveLength(
      41 - round
    );
  });

  it("rebuilt with the same deal attempt it ends exactly as the table that never stopped", () => {
    const rebuilt = rebuiltIn(17);
    rebuilt.table.start();

    expect(playOut(rebuilt)).toEqual(whole.table.result());
  });

  it("two crashes: each replayed round carries the attempt it was dealt with", () => {
    const second = rebuiltIn(10, { dealAttempt: 1 });
    second.table.start();
    second.clock.runUntil(() => second.checkpoints.length === 3);
    const third = restoreTable(JSON.stringify(second.checkpoints[2]), { ...FINAL, dealAttempt: 2 });
    third.table.start();

    const attempts = playOut(third).rounds.map((played) => played.dealAttempt);

    expect(attempts.slice(0, 9)).toEqual(Array(9).fill(0));
    expect(attempts.slice(9, 12)).toEqual([1, 1, 1]);
    expect(attempts.slice(12)).toEqual(Array(28).fill(2));
  });
});

describe("a checkpoint belongs to a match of one length", () => {
  const sevenRounds = (() => {
    const world = openTable({ rounds: 7 });
    world.table.start();
    world.clock.runUntil(() => world.checkpoints.length === 2);
    return JSON.stringify(world.checkpoints[1]);
  })();

  it("a table of the same number of rounds is rebuilt from it", () => {
    const rebuilt = restoreTable(sevenRounds, { rounds: 7, dealAttempt: 1 });

    expect(rebuilt.table.publicView().game).toMatchObject({ currentRound: 3, totalRounds: 7 });
    rebuilt.table.start();
    expect(playOut(rebuilt).rounds).toHaveLength(7);
  });

  it.each([3, 6, 8, 40])("a table of %i rounds refuses the checkpoint of a 7-round match", (rounds) => {
    expect(() => restoreTable(sevenRounds, { rounds, dealAttempt: 1 })).toThrow(
      `This is a checkpoint of a match of 7 rounds, and the table plays ${rounds}.`
    );
  });
});

describe("a long match and the game's memory of requests", () => {
  it("a copy of a request from round 1 that arrives in round 30 is still known: accepted, and nothing changes", () => {
    const world = openTable(FINAL);
    world.table.start();
    world.clock.advance(PACE.botPaceMs);
    const first = turnOf(world)!;
    const userId = userAt(world, first.seat)!;
    const command = { type: "bid", requestId: "from-round-1", turnId: first.turnId, bid: 2 } as const;
    expect(world.table.command(userId, command)).toEqual({ ok: true });
    world.clock.runUntil(() => world.table.publicView().game.currentRound === 30 && turnOf(world) !== undefined);
    const before = JSON.stringify([world.table.publicView(), world.updates.length, world.clock.pendingTimers()]);

    expect(world.table.command(userId, command)).toEqual({ ok: true });

    expect(JSON.stringify([world.table.publicView(), world.updates.length, world.clock.pendingTimers()])).toBe(before);
    expect(world.table.publicView().seats[first.seat]).toMatchObject({ control: "autopilot" });
    expect(FOUR).toContain(userId);
  });
});
