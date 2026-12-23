import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { CupTableHost } from "../../src/cup/CupTableHost.js";
import { FakeClock } from "./fakeClock.js";
import {
  expectedDeal,
  FOUR,
  handsOf,
  inputOf,
  DEAL_PAUSE,
  openTable,
  OTHER_SEED,
  PACE,
  playOut,
  type TableOptions,
  type Tile,
  type World
} from "./tableWorld.js";
import { publicKeyOf } from "./keys.js";

const bySeat = (deck: readonly Tile[]): Tile[][] => [0, 1, 2, 3].map((seat) => deck.slice(seat * 7, seat * 7 + 7));

/** The hands the four people hold at the first sight of each round, by round number. */
function dealsSeen(world: World): Map<number, (readonly Tile[] | undefined)[]> {
  const seen = new Map<number, (readonly Tile[] | undefined)[]>();
  const look = (): void => {
    const { game, seats } = world.table.publicView();
    if (!seen.has(game.currentRound) && seats.every((seat) => seat.handCount === 7)) {
      seen.set(game.currentRound, handsOf(world));
    }
  };
  look();
  world.clock.runUntil(() => {
    look();
    return world.table.state() === "complete";
  });
  return seen;
}

describe("a cup table's deals come from the cup's seed", () => {
  it("the game is made as the table is opened, before its start", () => {
    const world = openTable({ startsIn: 60_000 });

    expect(world.table.state()).toBe("seated");
    expect(world.table.publicView().game).toMatchObject({ phase: "bidding", currentRound: 1, totalRounds: 3 });
    expect(world.table.publicView().game.turnId).toBeUndefined();
  });

  it("round 1 is the game's own shuffle of dealSeed(seed, stage, table, 1, dealAttempt)", () => {
    const world = openTable({ stage: 2, tableNo: 5, dealAttempt: 3 });

    expect(handsOf(world)).toEqual(bySeat(expectedDeal(world.input, 1)));
  });

  it("every round of the match is dealt from its own deal seed", () => {
    const world = openTable();

    const seen = dealsSeen(world);

    expect([...seen.keys()]).toEqual([1, 2, 3]);
    for (const round of [1, 2, 3]) {
      expect(seen.get(round), `round ${round}`).toEqual(bySeat(expectedDeal(world.input, round)));
    }
    expect(seen.get(2)).not.toEqual(seen.get(1));
    expect(seen.get(3)).not.toEqual(seen.get(2));
  });

  it("the same seed, stage, table and deal attempt always give the same deal", () => {
    expect(handsOf(openTable())).toEqual(handsOf(openTable()));
  });

  it.each<[string, TableOptions]>([
    ["seed", { seed: OTHER_SEED }],
    ["stage", { stage: 1 }],
    ["table number", { tableNo: 8 }],
    ["deal attempt", { dealAttempt: 1 }]
  ])("another %s gives another deal", (_what, change) => {
    expect(handsOf(openTable(change))).not.toEqual(handsOf(openTable()));
  });

  it("the cup's id and the names at the table do not change the deal", () => {
    const renamed = openTable({ cupId: "cup-2027-W01", people: ["eve", "fay", "gus", "hal"] });

    expect(handsOf(renamed)).toEqual(handsOf(openTable()));
  });

  it("the seat that deals round 1 comes from the cup's seed, and the next seat bids first", () => {
    const dealers = Array.from({ length: 24 }, (_, i) => {
      const world = openTable({ stage: i % 3, tableNo: 1 + i });
      const { game } = world.table.publicView();
      expect(game.dealerIndex).toBe(cup.firstDealer(world.input.masterSeed, i % 3, 1 + i));
      expect(game.currentPlayerIndex).toBe((game.dealerIndex + 1) % 4);
      return game.dealerIndex;
    });

    expect(new Set(dealers).size).toBe(4);
  });

  it("a round dealt again has other tiles and the same dealer", () => {
    for (const tableNo of [1, 2, 3, 4, 5, 6]) {
      const first = openTable({ tableNo });
      for (const dealAttempt of [1, 2, 3, 4, 5]) {
        const again = openTable({ tableNo, dealAttempt });
        expect(again.table.publicView().game.dealerIndex).toBe(first.table.publicView().game.dealerIndex);
        expect(handsOf(again)).not.toEqual(handsOf(first));
      }
    }
  });

  it("plays the rounds it is opened with on the cup's move clock", () => {
    const world = openTable();
    world.clock.advance(DEAL_PAUSE);

    const { game } = world.table.publicView();

    expect(game.totalRounds).toBe(3);
    expect(game.deadlineAt).toBe(world.clock.now() + 30_000);
    expect(playOut(world).rounds.map((round) => round.round)).toEqual([1, 2, 3]);
  });
});

describe("what a cup table refuses to be opened with", () => {
  const deps = () => {
    const clock = new FakeClock();
    return {
      clock: clock.now,
      createScheduler: clock.createScheduler,
      pace: PACE,
      listener: { onUpdate: () => undefined, onCheckpoint: () => undefined, onResult: () => undefined }
    };
  };
  const open = (change: (input: ReturnType<typeof inputOf>) => unknown): (() => unknown) => {
    return () => CupTableHost.open(change(inputOf()) as ReturnType<typeof inputOf>, deps());
  };

  it("opens with what the draw gives", () => {
    expect(open((input) => input)).not.toThrow();
  });

  it("seats that are not in seat order", () => {
    expect(
      open((input) => {
        const [a, b, c, d] = input.table.seats;
        return { ...input, table: { ...input.table, seats: [b, a, c, d] } };
      })
    ).toThrow("seat order");
  });

  it("an account in two seats", () => {
    expect(open(() => inputOf({ people: ["ann", "ben", "ann", "dan"] }))).toThrow("more than one seat");
  });

  it("a person without a name", () => {
    expect(open((input) => ({ ...input, displayNames: { ann: "Ann", ben: "Ben", cid: "Cid" } }))).toThrow("no display name");
    expect(open((input) => ({ ...input, displayNames: { ...input.displayNames, dan: "" } }))).toThrow("no display name");
  });

  it("a person without an avatar key", () => {
    expect(open((input) => ({ ...input, avatars: { ann: "avatar-01", ben: "avatar-02", cid: "avatar-03" } }))).toThrow("no avatar");
    expect(open((input) => ({ ...input, avatars: { ...input.avatars, dan: "" } }))).toThrow("no avatar");
  });

  it("a person without a public key", () => {
    expect(open((input) => ({ ...input, publicKeys: { ...input.publicKeys, dan: undefined } }))).toThrow("no public key");
  });

  it("a bot after the heats", () => {
    expect(open(() => inputOf({ people: ["ann", "ben", "cid", null], stage: 1 }))).toThrow("only in the heats");
    expect(open(() => inputOf({ people: ["ann", "ben", "cid", null], stage: 0 }))).not.toThrow();
  });

  it("a table of bots only", () => {
    expect(open(() => inputOf({ people: [null, null, null, null] }))).toThrow("no person");
    expect(open(() => inputOf({ people: [null, null, null, "dan"] }))).not.toThrow();
  });

  it.each([-1, 0.5, Number.NaN])("deal attempt %s", (dealAttempt) => {
    expect(open((input) => ({ ...input, dealAttempt }))).toThrow("deal attempt");
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, undefined, null, "1000000"])("a start that is no instant (%s)", (startsAt) => {
    expect(open((input) => ({ ...input, startsAt }))).toThrow("instant it starts at");
  });

  it.each([0, 1, 999_999.5, 5_000_000])("any instant will do for the start, past or to come (%s)", (startsAt) => {
    expect(open((input) => ({ ...input, startsAt }))).not.toThrow();
  });

  it("keeps the names it was given for the people it seats", () => {
    const world = openTable({ people: [...FOUR.slice(0, 3), null] });

    expect(world.table.publicView().seats.map((seat) => (seat.kind === "user" ? seat.displayName : null))).toEqual([
      "ANN!",
      "BEN!",
      "CID!",
      null
    ]);
  });

  it("shows each person with the avatar key it was opened with, and a bot with none", () => {
    const world = openTable({ people: [...FOUR.slice(0, 3), null] });

    expect(world.table.publicView().seats.map((seat) => (seat.kind === "user" ? seat.avatar : null))).toEqual([
      "avatar-ann",
      "custom:ben:7",
      "avatar-cid",
      null
    ]);
    expect(world.table.seatView("ben")!.seats[1]).toMatchObject({ publicKey: publicKeyOf("ben"), avatar: "custom:ben:7" });
  });
});
