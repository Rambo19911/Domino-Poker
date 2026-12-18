import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { FakeClock } from "./fakeClock.js";
import {
  DEAL_PAUSE,
  expectedDeal,
  FOUR,
  handsOf,
  MOVE_CLOCK,
  openTable,
  PACE,
  playWith,
  restoreTable,
  ROUND_PAUSE,
  sightOf,
  tilesIn,
  turnOf,
  type Tile,
  type World
} from "./tableWorld.js";

const COUNTDOWN = 60_000;
const bySeat = (deck: readonly Tile[]): Tile[][] => [0, 1, 2, 3].map((seat) => deck.slice(seat * 7, seat * 7 + 7));
const momentOf = (world: World): cup.TableMoment => world.table.publicView().moment;
const handCounts = (world: World): number[] => world.table.publicView().seats.map((seat) => seat.handCount);

describe("the countdown: a table before the instant it starts at", () => {
  it("is seated and says the instant play starts", () => {
    const world = openTable({ startsIn: COUNTDOWN });

    expect(world.table.state()).toBe("seated");
    expect(momentOf(world)).toEqual({ kind: "countdown", startsAt: world.input.startsAt });
    expect(world.input.startsAt).toBe(world.clock.now() + COUNTDOWN);
  });

  it("shows who sits where, who deals and who bids first", () => {
    const world = openTable({ startsIn: COUNTDOWN, people: ["ann", "ben", "cid", null], stage: 0, tableNo: 3 });
    world.table.setPresence("ben", "online");

    const { seats, game } = world.table.publicView();

    expect(seats.map((seat) => (seat.kind === "user" ? [seat.displayName, seat.presence, seat.control] : "bot"))).toEqual([
      ["ANN!", "offline", "player"],
      ["BEN!", "online", "player"],
      ["CID!", "offline", "player"],
      "bot"
    ]);
    expect(game.dealerIndex).toBe(cup.firstDealer(world.input.masterSeed, 0, 3));
    expect(game.currentPlayerIndex).toBe((game.dealerIndex + 1) % 4);
    expect(game).toMatchObject({ phase: "bidding", currentRound: 1, totalRounds: 3 });
  });

  it("shows no tile to anyone, and no count of tiles, for as long as it lasts", () => {
    const world = openTable({ startsIn: COUNTDOWN });

    for (const elapsed of [0, 1, COUNTDOWN / 2, COUNTDOWN - 1]) {
      world.clock.advance(elapsed - (world.clock.now() - (world.input.startsAt - COUNTDOWN)));
      expect(tilesIn(JSON.parse(sightOf(world))), `after ${elapsed} ms`).toEqual([]);
      expect(handCounts(world)).toEqual([0, 0, 0, 0]);
      expect(handsOf(world)).toEqual([[], [], [], []]);
      expect(momentOf(world).kind).toBe("countdown");
    }
  });

  it("opens no turn, runs no move clock and tells nothing", () => {
    const world = openTable({ startsIn: COUNTDOWN });

    world.clock.advance(COUNTDOWN - 1);

    expect(turnOf(world)).toBeUndefined();
    expect(world.table.publicView().game.deadlineAt).toBeUndefined();
    expect(world.updates).toEqual([]);
    expect(world.clock.pendingTimers()).toBe(1);
    expect(world.clock.nextFireAt()).toBe(world.input.startsAt);
  });

  it.each([1, 2, 7])("rebuilt during the countdown with deal attempt %i, it shows exactly what it showed", (dealAttempt) => {
    const first = openTable({ startsIn: COUNTDOWN, people: ["ann", "ben", "cid", null] });
    first.clock.advance(20_000);
    const shown = sightOf(first);

    // The server is back 5 s later; the start instant is the one the players were told.
    const later = new FakeClock(first.clock.now() + 5_000);
    const rebuilt = openTable({ clock: later, startsIn: first.input.startsAt - later.now(), people: ["ann", "ben", "cid", null], dealAttempt });

    expect(rebuilt.input.startsAt).toBe(first.input.startsAt);
    expect(sightOf(rebuilt)).toBe(shown);
    expect(rebuilt.table.state()).toBe("seated");
    expect(rebuilt.clock.nextFireAt()).toBe(first.input.startsAt);
  });

  it("disposed of during the countdown, it never starts", () => {
    const world = openTable({ startsIn: COUNTDOWN });
    world.table.dispose();

    world.clock.advance(COUNTDOWN + MOVE_CLOCK);

    expect(world.table.state()).toBe("seated");
    expect(momentOf(world).kind).toBe("countdown");
    expect(world.updates).toEqual([]);
    expect(world.clock.pendingTimers()).toBe(0);
  });
});

describe("the start: a table starts itself", () => {
  it("at the start instant the tiles appear, and the table says so once", () => {
    const world = openTable({ startsIn: COUNTDOWN });

    world.clock.advance(COUNTDOWN);

    expect(world.table.state()).toBe("running");
    expect(world.updates).toEqual([{ events: [] }]);
    expect(momentOf(world)).toEqual({ kind: "dealing", until: world.input.startsAt + DEAL_PAUSE });
    expect(handCounts(world)).toEqual([7, 7, 7, 7]);
    expect(handsOf(world)).toEqual(bySeat(expectedDeal(world.input, 1)));
  });

  it("not one millisecond early", () => {
    const world = openTable({ startsIn: COUNTDOWN });

    world.clock.advance(COUNTDOWN - 1);
    expect(world.table.state()).toBe("seated");
    world.clock.advance(1);
    expect(world.table.state()).toBe("running");
  });

  it("the first turn opens one deal pause after the start, and the move clock runs from then", () => {
    const world = openTable({ startsIn: COUNTDOWN });
    world.clock.advance(COUNTDOWN);

    world.clock.advance(DEAL_PAUSE - 1);
    expect(turnOf(world)).toBeUndefined();
    expect(world.table.publicView().game.deadlineAt).toBeUndefined();
    expect(momentOf(world).kind).toBe("dealing");

    world.clock.advance(1);
    const { game, moment } = world.table.publicView();
    expect(moment).toEqual({ kind: "play" });
    expect(game.turnId).toBeDefined();
    expect(game.currentPlayerIndex).toBe((game.dealerIndex + 1) % 4);
    expect(game.deadlineAt).toBe(world.input.startsAt + DEAL_PAUSE + MOVE_CLOCK);
  });

  it("a table opened at or after its start instant starts as it is opened, without a countdown", () => {
    for (const startsIn of [0, -1, -45_000]) {
      const world = openTable({ startsIn });

      expect(world.table.state()).toBe("running");
      expect(momentOf(world)).toEqual({ kind: "dealing", until: world.clock.now() + DEAL_PAUSE });
      expect(handsOf(world)).toEqual(bySeat(expectedDeal(world.input, 1)));
      // Nobody has a view of a table that is still being made: there is nothing to say yet.
      expect(world.updates).toEqual([]);

      world.clock.advance(DEAL_PAUSE);
      expect(world.table.publicView().game.deadlineAt).toBe(world.clock.now() + MOVE_CLOCK);
    }
  });

  it("there is no other way to start it: the instant alone decides", () => {
    const world = openTable({ startsIn: COUNTDOWN });

    expect((world.table as unknown as Record<string, unknown>).start).toBeUndefined();
  });

  it("the match is the same whether the table counted down or not", () => {
    const counted = openTable({ startsIn: COUNTDOWN });
    const atOnce = openTable();

    playWith(counted, FOUR, () => counted.table.state() === "complete");
    playWith(atOnce, FOUR, () => atOnce.table.state() === "complete");

    expect(counted.table.result()).toEqual(atOnce.table.result());
    expect(counted.clock.now() - counted.input.startsAt).toBe(atOnce.clock.now() - atOnce.input.startsAt);
  });
});

describe("the deal pause: a deal is shown before its first turn opens", () => {
  /** Runs four instant players until round `round` is on the table, and returns the instant it was dealt. */
  function dealtAt(world: World, round: number): number {
    playWith(world, FOUR, () => world.table.publicView().game.currentRound === round);
    return world.clock.now();
  }

  it.each([2, 3])("round %i: the tiles are there, no turn is open, and the pause is one deal pause long", (round) => {
    const world = openTable();

    const dealt = dealtAt(world, round);

    expect(momentOf(world)).toEqual({ kind: "dealing", until: dealt + DEAL_PAUSE });
    expect(handCounts(world)).toEqual([7, 7, 7, 7]);
    expect(handsOf(world)).toEqual(bySeat(expectedDeal(world.input, round)));
    expect(turnOf(world)).toBeUndefined();

    world.clock.advance(DEAL_PAUSE - 1);
    expect(turnOf(world)).toBeUndefined();
    world.clock.advance(1);
    expect(momentOf(world)).toEqual({ kind: "play" });
    expect(world.table.publicView().game.deadlineAt).toBe(dealt + DEAL_PAUSE + MOVE_CLOCK);
  });

  it("the update that brings a deal already shows the pause", () => {
    const world = openTable();
    const moments: (cup.TableMoment | undefined)[] = [];
    const seen = { updates: 0 };

    playWith(world, FOUR, () => {
      for (const update of world.updates.slice(seen.updates)) {
        // The game reports a round's result as it deals the next one, or closes the match.
        if (update.events.some(({ event }) => event.type === "ROUND_RESULT")) {
          moments.push(momentOf(world));
        }
      }
      seen.updates = world.updates.length;
      return world.table.state() === "complete";
    });

    expect(moments.map((moment) => moment?.kind)).toEqual(["dealing", "dealing", "over"]);
  });

  it("a table rebuilt from a checkpoint goes on at once: the round dealt anew, with its deal pause", () => {
    const whole = openTable({ holdCheckpoints: true });
    playWith(whole, FOUR, () => whole.checkpoints.length === 1);
    const checkpoint = JSON.stringify(whole.checkpoints[0]);

    // Whatever the start instant says, a table with a finished round has started.
    for (const startsIn of [-600_000, 0, COUNTDOWN]) {
      const rebuilt = restoreTable(checkpoint, { dealAttempt: 1, startsIn });

      expect(rebuilt.table.state()).toBe("running");
      expect(momentOf(rebuilt)).toEqual({ kind: "dealing", until: rebuilt.clock.now() + DEAL_PAUSE });
      expect(rebuilt.table.publicView().game.currentRound).toBe(2);
      expect(handsOf(rebuilt)).toEqual(bySeat(expectedDeal(rebuilt.input, 2, 1)));
      expect(rebuilt.updates).toEqual([]);

      rebuilt.clock.advance(DEAL_PAUSE - 1);
      expect(turnOf(rebuilt)).toBeUndefined();
      rebuilt.clock.advance(1);
      expect(rebuilt.table.publicView().game.deadlineAt).toBe(rebuilt.clock.now() + MOVE_CLOCK);
    }
  });
});

describe("an update and the moment it brings", () => {
  it("whoever looks at the table inside an update already sees the new moment", () => {
    const told: string[] = [];
    const world = openTable({
      rounds: 2,
      startsIn: COUNTDOWN,
      atUpdate: (table) => {
        const moment = table.publicView().moment;
        const label = moment.kind === "round_result" && moment.until !== undefined ? "round_result until" : moment.kind;
        if (told.at(-1) !== label) told.push(label);
      }
    });

    playWith(world, FOUR, () => world.table.state() === "complete");

    expect(told).toEqual(["dealing", "play", "round_result", "round_result until", "dealing", "play", "over"]);
  });

  it("the update that brings a deal brings the tiles with it", () => {
    const counts: number[][] = [];
    const world = openTable({
      rounds: 2,
      startsIn: COUNTDOWN,
      atUpdate: (table) => {
        const view = table.publicView();
        if (view.moment.kind === "dealing") counts.push(view.seats.map((seat) => seat.handCount));
      }
    });

    playWith(world, FOUR, () => world.table.state() === "complete");

    expect(counts).toEqual([
      [7, 7, 7, 7],
      [7, 7, 7, 7]
    ]);
  });
});

describe("between rounds: a round's result stays on show before the next deal", () => {
  /** Four instant players play until round `round` is over and recorded. Returns that instant. */
  function endOfRound(world: World, round: number): number {
    playWith(world, FOUR, () => world.checkpoints.length === round);
    return world.clock.now();
  }
  const roundOf = (world: World): number => world.table.publicView().game.currentRound;

  it("when a round ends the table says so, and shows its result with no instant while the round is not saved", () => {
    const world = openTable({ holdCheckpoints: true });
    playWith(world, FOUR, () => world.table.publicView().game.phase === "roundEnd");
    expect(momentOf(world)).toEqual({ kind: "play" });
    const told = world.updates.length;

    endOfRound(world, 1);

    expect(momentOf(world)).toEqual({ kind: "round_result", round: 1 });
    expect(world.updates.slice(told)).toEqual([{ events: [] }]);
    expect(world.table.publicView().seats.map((seat) => seat.points)).toEqual(
      world.checkpoints[0]!.rounds[0]!.seats.map((seat) => seat.points)
    );
    expect(turnOf(world)).toBeUndefined();
    expect(world.clock.pendingTimers()).toBe(0);
  });

  it("once the round is saved the moment says when the next deal comes: one round pause after the round ended", () => {
    const world = openTable({ holdCheckpoints: true });
    const ended = endOfRound(world, 1);
    world.clock.advance(2_000);
    const told = world.updates.length;

    world.table.checkpointSaved(1);

    expect(momentOf(world)).toEqual({ kind: "round_result", round: 1, until: ended + ROUND_PAUSE });
    expect(world.updates.slice(told)).toEqual([{ events: [] }]);
    expect(roundOf(world)).toBe(1);
    expect(world.clock.nextFireAt()).toBe(ended + ROUND_PAUSE);
  });

  it("the next round is dealt at that instant, not a millisecond before, and its deal pause follows", () => {
    const world = openTable({ holdCheckpoints: true });
    const ended = endOfRound(world, 1);
    world.table.checkpointSaved(1);

    world.clock.advance(ROUND_PAUSE - 1);
    expect(roundOf(world)).toBe(1);
    expect(handCounts(world)).toEqual([0, 0, 0, 0]);
    world.clock.advance(1);

    expect(roundOf(world)).toBe(2);
    expect(momentOf(world)).toEqual({ kind: "dealing", until: ended + ROUND_PAUSE + DEAL_PAUSE });
    expect(handsOf(world)).toEqual(bySeat(expectedDeal(world.input, 2)));
    world.clock.advance(DEAL_PAUSE);
    expect(world.table.publicView().game.deadlineAt).toBe(ended + ROUND_PAUSE + DEAL_PAUSE + MOVE_CLOCK);
  });

  it("saved as soon as it is handed out, the pause is exactly one round pause", () => {
    const world = openTable();

    const ended = endOfRound(world, 1);

    expect(momentOf(world)).toEqual({ kind: "round_result", round: 1, until: ended + ROUND_PAUSE });
    world.clock.runUntil(() => roundOf(world) === 2);
    expect(world.clock.now()).toBe(ended + ROUND_PAUSE);
  });

  it.each([0, 1, 5_000])("a save that ends %i ms after the pause: the round is dealt the instant it is saved", (late) => {
    const world = openTable({ holdCheckpoints: true });
    endOfRound(world, 1);

    world.clock.advance(ROUND_PAUSE + late);
    expect(roundOf(world)).toBe(1);
    expect(momentOf(world)).toEqual({ kind: "round_result", round: 1 });
    const told = world.updates.length;
    world.table.checkpointSaved(1);

    expect(roundOf(world)).toBe(2);
    expect(momentOf(world)).toEqual({ kind: "dealing", until: world.clock.now() + DEAL_PAUSE });
    expect(world.updates.slice(told)).toHaveLength(1);
  });

  it("a save that ends one millisecond before the pause does still waits for it", () => {
    const world = openTable({ holdCheckpoints: true });
    const ended = endOfRound(world, 1);

    world.clock.advance(ROUND_PAUSE - 1);
    world.table.checkpointSaved(1);

    expect(roundOf(world)).toBe(1);
    expect(momentOf(world)).toEqual({ kind: "round_result", round: 1, until: ended + ROUND_PAUSE });
    world.clock.advance(1);
    expect(roundOf(world)).toBe(2);
  });

  it("saying twice that a round is saved does not shorten or restart the pause", () => {
    const world = openTable({ holdCheckpoints: true });
    const ended = endOfRound(world, 1);
    world.table.checkpointSaved(1);
    world.clock.advance(3_000);
    const before = sightOf(world) + world.updates.length;

    world.table.checkpointSaved(1);
    world.table.checkpointSaved(2);

    expect(sightOf(world) + world.updates.length).toBe(before);
    world.clock.runUntil(() => roundOf(world) === 2);
    expect(world.clock.now()).toBe(ended + ROUND_PAUSE);
  });

  it("every round but the last has its pause; after the last the result comes at once", () => {
    const world = openTable();
    const pauses: number[] = [];
    let lastTrickAt = 0;
    const seen = { updates: 0, moment: "" };

    playWith(world, FOUR, () => {
      const moment = momentOf(world);
      if (moment.kind === "round_result" && seen.moment !== "round_result") {
        pauses.push(moment.round);
      }
      seen.moment = moment.kind;
      for (const update of world.updates.slice(seen.updates)) {
        if (update.events.some(({ event }) => event.type === "TRICK_COMPLETED")) {
          lastTrickAt = world.clock.now();
        }
      }
      seen.updates = world.updates.length;
      return world.results.length === 1;
    });

    expect(pauses).toEqual([1, 2]);
    expect(momentOf(world)).toEqual({ kind: "over" });
    // A person played the last tile: the table closes the round one server pace later, and that is all.
    expect(world.clock.now() - lastTrickAt).toBe(PACE.botPaceMs);
  });

  it("disposed of during the pause, it deals nothing more and shows the moment it was stopped in", () => {
    const world = openTable();
    const ended = endOfRound(world, 1);
    world.clock.advance(1_000);
    world.table.dispose();

    world.clock.advance(ROUND_PAUSE + DEAL_PAUSE + MOVE_CLOCK);

    expect(roundOf(world)).toBe(1);
    expect(momentOf(world)).toEqual({ kind: "round_result", round: 1, until: ended + ROUND_PAUSE });
    expect(world.table.state()).toBe("running");
    expect(world.clock.pendingTimers()).toBe(0);
  });
});
