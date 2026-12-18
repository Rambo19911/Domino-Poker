import { describe, expect, it } from "vitest";

import { FakeClock } from "./fakeClock.js";
import {
  act,
  DEAL_PAUSE,
  expectedDeal,
  FOUR,
  handsOf,
  MOVE_CLOCK,
  openTable,
  playWith,
  restoreTable,
  ROUND_PAUSE,
  sightOf,
  TIMED_OUT,
  tilesIn,
  turnOf,
  userAt,
  type TableOptions,
  type Tile,
  type World
} from "./tableWorld.js";

/**
 * The moments around play (the countdown, a deal on show, a round's result on
 * show) as recovery, the seats and commands meet them.
 */

const COUNTDOWN = 60_000;
const THREE = ["ann", "ben", "cid"];
const bySeat = (deck: readonly Tile[]): Tile[][] => [0, 1, 2, 3].map((seat) => deck.slice(seat * 7, seat * 7 + 7));
const kindOf = (world: World): string => world.table.publicView().moment.kind;
const roundOf = (world: World): number => world.table.publicView().game.currentRound;
const controlOf = (world: World, seat: number): string => {
  const at = world.table.publicView().seats[seat]!;
  return at.kind === "user" ? at.control : "bot";
};
const typesOf = (world: World, from = 0): string[] =>
  world.updates.slice(from).flatMap((update) => update.events.map((entry) => entry.event.type));

/** A table stopped in a moment where no turn is open, one second into it. `players` act at once on the way. */
const STOPS = ["the countdown", "the first deal's pause", "a round's result, not saved", "a round's result, saved", "a later deal's pause"] as const;
type Stop = (typeof STOPS)[number];

function stoppedIn(stop: Stop, players: readonly string[] = FOUR, options: TableOptions = {}): World {
  if (stop === "the countdown") {
    const world = openTable({ ...options, startsIn: COUNTDOWN });
    world.clock.advance(1_000);
    return world;
  }
  const world = openTable({ ...options, holdCheckpoints: true });
  if (stop !== "the first deal's pause") {
    playWith(world, players, () => world.checkpoints.length === 1);
    if (stop !== "a round's result, not saved") {
      world.table.checkpointSaved(1);
    }
    if (stop === "a later deal's pause") {
      world.clock.runUntil(() => roundOf(world) === 2);
    }
  }
  world.clock.advance(1_000);
  return world;
}

const EXPECTED_MOMENT: Record<Stop, string> = {
  "the countdown": "countdown",
  "the first deal's pause": "dealing",
  "a round's result, not saved": "round_result",
  "a round's result, saved": "round_result",
  "a later deal's pause": "dealing"
};

/** Everything about a table that a refused call must leave alone. */
const stateOf = (world: World): string =>
  JSON.stringify([sightOf(world), world.table.state(), world.updates.length, world.clock.pendingTimers(), world.clock.nextFireAt()]);

const ALL_TILES: Tile[] = Array.from({ length: 7 }, (_, a) => a).flatMap((side1) =>
  Array.from({ length: 7 - side1 }, (_, b) => ({ side1, side2: side1 + b }))
);

describe("a command while no turn is open", () => {
  it.each(STOPS)("in %s a bid and every move are refused the same way, and nothing changes", (stop) => {
    const world = stoppedIn(stop);
    expect(kindOf(world)).toBe(EXPECTED_MOMENT[stop]);
    const before = stateOf(world);
    // The turn ids a client could try: the last it saw, and the ones the table will give next.
    const turnIds = ["0.1", "0.2", "0.32", "0.33", "0.34"];
    const answers = new Set<string>();
    let requests = 0;

    for (const userId of FOUR) {
      for (const turnId of turnIds) {
        const requestId = (): string => `guess-${(requests += 1)}`;
        answers.add(JSON.stringify(world.table.command(userId, { type: "bid", requestId: requestId(), turnId, bid: 1 })));
        for (const tile of ALL_TILES) {
          answers.add(JSON.stringify(world.table.command(userId, { type: "move", requestId: requestId(), turnId, tile })));
        }
      }
    }

    // One answer whatever was sent: a refusal that told a held tile from another would show the hidden hand.
    expect([...answers]).toEqual([JSON.stringify({ ok: false, reason: "rejected", code: "turn_not_started" })]);
    expect(requests).toBe(4 * 5 * 29);
    expect(stateOf(world)).toBe(before);
  });

  it.each(STOPS)("refused in %s, they leave the rest of the match exactly as it would have been", (stop) => {
    const disturbed = stoppedIn(stop);
    const quiet = stoppedIn(stop);
    for (const userId of FOUR) {
      disturbed.table.command(userId, { type: "bid", requestId: `early-${userId}`, turnId: "0.1", bid: 3 });
    }

    for (const world of [disturbed, quiet]) {
      playWith(world, FOUR, () => {
        // Saying it again for a round that is saved changes nothing.
        world.table.checkpointSaved(world.checkpoints.length);
        return world.table.state() === "complete";
      });
    }

    expect(disturbed.table.result()).toEqual(quiet.table.result());
    expect(disturbed.clock.now()).toBe(quiet.clock.now());
    expect(typesOf(disturbed)).toEqual(typesOf(quiet));
  });

  it("the turn id of the first turn can be guessed, and a bid sent with it during the deal's pause is still refused", () => {
    const world = openTable();
    world.clock.advance(DEAL_PAUSE - 1);
    const first = (world.table.publicView().game.dealerIndex + 1) % 4;
    const userId = userAt(world, first)!;

    const early = world.table.command(userId, { type: "bid", requestId: "early", turnId: "0.1", bid: 2 });
    world.clock.advance(1);

    expect(early).toEqual({ ok: false, reason: "rejected", code: "turn_not_started" });
    expect(turnOf(world)).toEqual({ seat: first, turnId: "0.1" });
    expect(world.table.publicView().seats[first]!.bid).toBe(-1);
    expect(world.table.publicView().game.deadlineAt).toBe(world.clock.now() + MOVE_CLOCK);
  });

  it("a copy of the round's last accepted move that arrives during the result's pause is answered as accepted, and changes nothing", () => {
    const world = openTable({ holdCheckpoints: true });
    let last: { userId: string; command: Parameters<World["table"]["command"]>[1] } | undefined;
    // Play by hand so that the last request of the round is known.
    world.clock.runUntil(() => {
      const turn = turnOf(world);
      const view = turn === undefined ? undefined : world.table.seatView(userAt(world, turn.seat)!);
      if (turn !== undefined && view !== undefined) {
        const userId = userAt(world, turn.seat)!;
        const base = { requestId: `hand-${world.updates.length}`, turnId: turn.turnId };
        const tries: Parameters<World["table"]["command"]>[1][] =
          view.game.phase === "bidding"
            ? [{ type: "bid", ...base, bid: 1 }]
            : view.you.hand.flatMap((tile) => [
                { type: "move" as const, ...base, tile },
                { type: "move" as const, ...base, tile, declaredNumber: tile.side1 },
                { type: "move" as const, ...base, tile, declaredNumber: tile.side2 }
              ]);
        const accepted = tries.find((command) => world.table.command(userId, command).ok);
        if (accepted !== undefined) last = { userId, command: accepted };
      }
      return world.checkpoints.length === 1;
    });
    world.table.checkpointSaved(1);
    world.clock.advance(1_000);
    const before = stateOf(world);

    expect(kindOf(world)).toBe("round_result");
    expect(world.table.command(last!.userId, last!.command)).toEqual({ ok: true });
    expect(stateOf(world)).toBe(before);
  });
});

describe("presence and control in every moment", () => {
  it.each([...STOPS, "the open turn", "the finished match"] as const)("in %s a presence change is shown and told, and moves nothing", (stop) => {
    const world =
      stop === "the open turn" || stop === "the finished match" ? openTable() : stoppedIn(stop);
    if (stop === "the open turn") world.clock.advance(DEAL_PAUSE);
    if (stop === "the finished match") playWith(world, FOUR, () => world.table.state() === "complete");
    const told = world.updates.length;
    const timers = [world.clock.pendingTimers(), world.clock.nextFireAt()];
    const moment = world.table.publicView().moment;

    expect(world.table.setPresence("cid", "online")).toEqual({ ok: true });

    const cid = world.table.publicView().seats[2]!;
    expect(cid.kind === "user" && cid.presence).toBe("online");
    expect(world.updates.slice(told)).toEqual([{ events: [] }]);
    expect(world.table.publicView().moment).toEqual(moment);
    expect([world.clock.pendingTimers(), world.clock.nextFireAt()]).toEqual(timers);
    expect(world.table.resumeControl("cid")).toEqual({ ok: true });
    expect(world.updates.slice(told)).toHaveLength(1);
  });

  it("what a table tells during its countdown holds no tile either", () => {
    const world = stoppedIn("the countdown");

    for (const userId of FOUR) {
      world.table.setPresence(userId, "online");
      world.table.resumeControl(userId);
    }

    expect(world.updates).toHaveLength(4);
    expect(tilesIn(JSON.parse(JSON.stringify(world.updates)))).toEqual([]);
    expect(tilesIn(JSON.parse(sightOf(world)))).toEqual([]);
  });

  it.each(["a round's result, not saved", "a round's result, saved", "a later deal's pause"] as const)(
    "a seat on autopilot that comes back in %s is waited for in the next round, with a full clock",
    (stop) => {
      // Dan never acts: two timeouts in round 1 hand his seat to the autopilot.
      const world = stoppedIn(stop, THREE);
      expect(controlOf(world, 3)).toBe("autopilot");
      const told = world.updates.length;

      expect(world.table.resumeControl("dan")).toEqual({ ok: true });

      expect(controlOf(world, 3)).toBe("player");
      expect(world.updates.slice(told)).toEqual([{ events: [] }]);
      if (world.checkpoints.length === 1) world.table.checkpointSaved(1);
      playWith(world, THREE, () => turnOf(world)?.seat === 3);
      expect(roundOf(world)).toBe(2);
      expect(world.table.publicView().game.deadlineAt).toBe(world.clock.now() + MOVE_CLOCK);
    }
  );

  it("a seat left on autopilot stays on it through the pauses: it is never waited for", () => {
    const world = stoppedIn("a round's result, saved", THREE);

    playWith(world, THREE, () => turnOf(world)?.seat === 3);

    expect(roundOf(world)).toBe(2);
    expect(controlOf(world, 3)).toBe("autopilot");
    expect(world.table.publicView().game.deadlineAt).toBeUndefined();
  });
});

describe("the pauses and the count of timeouts", () => {
  /** Ann plays every turn of round 1 but her last tile, which the clock plays: one timeout behind her as the round ends. */
  function oneTimeoutBehindAnn(options: TableOptions = {}): World {
    const world = openTable(options);
    playWith(world, ["ben", "cid", "dan"], () => {
      const mine = world.table.seatView("ann")!;
      if (turnOf(world)?.seat === 0 && (mine.game.phase === "bidding" || mine.you.hand.length > 1)) {
        act(world, "ann");
      }
      return world.checkpoints.length === 1;
    });
    return world;
  }

  it("a round that ends with one timeout behind a seat is saved with that count", () => {
    const world = oneTimeoutBehindAnn();

    expect(world.checkpoints[0]!.seats[0]).toMatchObject({ control: { control: "player", timeoutsInARow: 1 } });
    expect(typesOf(world).filter((type) => type === "TURN_TIMEOUT")).toHaveLength(1);
  });

  it.each([0, 10 * MOVE_CLOCK])("the pauses add nothing to it, even when the save takes %i ms longer", (slowSave) => {
    const world = oneTimeoutBehindAnn({ holdCheckpoints: true });
    const told = world.updates.length;

    world.clock.advance(ROUND_PAUSE + slowSave);
    world.table.checkpointSaved(1);
    playWith(world, ["ben", "cid", "dan"], () => turnOf(world)?.seat === 0);

    // Still her own seat, with a whole clock: no pause counted as a move she missed.
    expect(roundOf(world)).toBe(2);
    expect(controlOf(world, 0)).toBe("player");
    expect(world.table.publicView().game.deadlineAt).toBe(world.clock.now() + MOVE_CLOCK);
    expect(typesOf(world, told)).not.toContain("TURN_TIMEOUT");
  });

  it("and take nothing from it: her next timeout, a round later, is the second in a row", () => {
    const world = oneTimeoutBehindAnn();
    playWith(world, ["ben", "cid", "dan"], () => turnOf(world)?.seat === 0);

    world.clock.advance(TIMED_OUT);

    expect(roundOf(world)).toBe(2);
    expect(controlOf(world, 0)).toBe("autopilot");
  });

  it("a move she makes after the pauses starts the count again, as in play", () => {
    const world = oneTimeoutBehindAnn();
    playWith(world, ["ben", "cid", "dan"], () => turnOf(world)?.seat === 0);
    act(world, "ann");
    playWith(world, ["ben", "cid", "dan"], () => turnOf(world)?.seat === 0);

    world.clock.advance(TIMED_OUT);

    expect(controlOf(world, 0)).toBe("player");
  });

  it("no move clock runs between a round's last tile and the next round's first turn", () => {
    const world = openTable({ holdCheckpoints: true });
    playWith(world, FOUR, () => world.checkpoints.length === 1);
    const told = world.updates.length;

    world.clock.advance(5 * MOVE_CLOCK);
    expect(world.clock.pendingTimers()).toBe(0);
    world.table.checkpointSaved(1);
    world.clock.advance(DEAL_PAUSE - 1);

    expect(typesOf(world, told)).toEqual(["ROUND_RESULT"]);
    expect(world.clock.pendingTimers()).toBe(1);
    expect(world.table.publicView().seats.map((seat) => (seat.kind === "user" ? seat.control : "bot"))).toEqual([
      "player",
      "player",
      "player",
      "player"
    ]);
  });
});

describe("a crash in a moment around play", () => {
  it("in the countdown, and the server is back after the start instant: the table starts as it is opened", () => {
    const first = openTable({ startsIn: COUNTDOWN });
    first.clock.advance(COUNTDOWN - 5_000);

    const later = new FakeClock(first.input.startsAt + 20_000);
    const rebuilt = openTable({ clock: later, startsIn: -20_000, dealAttempt: 1 });

    expect(rebuilt.input.startsAt).toBe(first.input.startsAt);
    expect(rebuilt.table.publicView().moment).toEqual({ kind: "dealing", until: later.now() + DEAL_PAUSE });
    expect(rebuilt.table.publicView().game.dealerIndex).toBe(first.table.publicView().game.dealerIndex);
    expect(handsOf(rebuilt)).toEqual(bySeat(expectedDeal(rebuilt.input, 1, 1)));
  });

  it("in the first deal's pause: round 1 is dealt anew by the same dealer, shown for a whole deal pause, and no old turn id fits", () => {
    const first = openTable();
    first.clock.advance(1_000);
    const seen = handsOf(first);

    const later = new FakeClock(first.clock.now() + 30_000);
    const rebuilt = openTable({ clock: later, startsIn: -31_000, dealAttempt: 1 });

    expect(rebuilt.table.state()).toBe("running");
    expect(rebuilt.table.publicView().moment).toEqual({ kind: "dealing", until: later.now() + DEAL_PAUSE });
    expect(handsOf(rebuilt)).toEqual(bySeat(expectedDeal(rebuilt.input, 1, 1)));
    expect(handsOf(rebuilt)).not.toEqual(seen);
    expect(rebuilt.table.publicView().game.dealerIndex).toBe(first.table.publicView().game.dealerIndex);
    rebuilt.clock.advance(DEAL_PAUSE - 1);
    expect(turnOf(rebuilt)).toBeUndefined();
    rebuilt.clock.advance(1);
    expect(turnOf(rebuilt)?.turnId).toBe("1.1");
  });

  it.each(["a round's result, saved", "a later deal's pause"] as const)(
    "in %s: the finished round keeps its points and the next round is dealt anew, with its deal pause",
    (stop) => {
      const first = stoppedIn(stop, THREE);
      const checkpoint = JSON.stringify(first.checkpoints[0]);
      const points = first.table.publicView().seats.map((seat) => seat.points);

      const rebuilt = restoreTable(checkpoint, { dealAttempt: 1, startsIn: -600_000 });

      expect(rebuilt.table.publicView().moment).toEqual({ kind: "dealing", until: rebuilt.clock.now() + DEAL_PAUSE });
      expect(roundOf(rebuilt)).toBe(2);
      expect(rebuilt.table.publicView().seats.map((seat) => seat.points)).toEqual(points);
      expect(handsOf(rebuilt)).toEqual(bySeat(expectedDeal(rebuilt.input, 2, 1)));
      expect(controlOf(rebuilt, 3)).toBe("autopilot");
      expect(rebuilt.updates).toEqual([]);
      playWith(rebuilt, THREE, () => rebuilt.table.state() === "complete");
      expect(rebuilt.table.result()!.rounds.map((round) => round.dealAttempt)).toEqual([0, 1, 1]);
    }
  );

  it("in a round's result that was not saved yet: there is no checkpoint of it, so the whole round is played again", () => {
    const first = stoppedIn("a round's result, not saved");
    expect(first.checkpoints).toHaveLength(1);

    // What the database holds is what was acknowledged: nothing. The table is opened again.
    const later = new FakeClock(first.clock.now() + 30_000);
    const rebuilt = openTable({ clock: later, startsIn: first.input.startsAt - later.now(), dealAttempt: 1 });

    expect(roundOf(rebuilt)).toBe(1);
    expect(rebuilt.table.publicView().moment.kind).toBe("dealing");
    expect(rebuilt.table.publicView().seats.map((seat) => seat.points)).toEqual([0, 0, 0, 0]);
  });
});
